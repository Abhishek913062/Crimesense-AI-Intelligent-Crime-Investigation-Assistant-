"""Investigation graph in Neo4j.

Simple idea of Neo4j:
- A NODE is a thing: a person, place, vehicle... e.g. (:Entity:Person {name: "Kiran"})
- A RELATIONSHIP is an arrow between two nodes, with a type: (Kiran)-[:FRIEND_OF]->(Sam)
- Cypher is Neo4j's query language. MATCH = find, MERGE = find-or-create, SET = update.

How we use it (a "read model"):
- MongoDB (`entities`, `relationships` collections) is the SOURCE OF TRUTH: it has the audit trail,
  the review status, the notes...
- Every time an entity or relationship changes, we copy it here with `sync_entity` /
  `sync_relationship`. If Neo4j was down, `rebuild_case` copies the whole case again.
- Neo4j answers the questions it is great at: shortest path between two people,
  neighbours within N steps, the same person in other cases.

Every node has `id` (the MongoDB id) and `case_id`, so each case has its own graph.
"""
import logging
import re

from app.db.neo4j import driver

log = logging.getLogger(__name__)

# Entity type -> Neo4j label (fixed list, so it's safe to put in the query)
LABELS = {
    "person": "Person", "vehicle": "Vehicle", "weapon": "Weapon", "object": "Object",
    "location": "Location", "organization": "Organization", "document": "Document",
    "phone": "Phone", "other": "Other",
}
ALL_LABELS = ":".join(LABELS.values())


def relation_type(text: str) -> str:
    """Make a safe relationship type like FRIEND_OF (Neo4j can't take these as parameters)."""
    clean = re.sub(r"[^A-Z0-9_]", "_", text.strip().upper())
    clean = re.sub(r"_+", "_", clean).strip("_")
    return clean[:40] if clean and clean[0].isalpha() else "RELATED_TO"


def _node_props(e: dict) -> dict:
    return {
        "id": str(e["_id"]), "case_id": e["case_id"], "name": e["name"], "type": e["type"],
        "role": e.get("role", ""), "confidence": e.get("confidence", "unverified"),
        "poi": bool(e.get("person_of_interest")), "aliases": e.get("aliases", []),
    }


async def _write_entity(session, e: dict) -> None:
    label = LABELS.get(e["type"], "Other")
    # REMOVE all type labels first, in case the type was corrected
    await session.run(
        f"MERGE (n:Entity {{id: $id}}) REMOVE n:{ALL_LABELS} SET n:{label}, n += $props",
        id=str(e["_id"]), props=_node_props(e),
    )


async def _write_relationship(session, r: dict) -> None:
    await session.run("MATCH ()-[x {id: $id}]-() DELETE x", id=str(r["_id"]))
    if r["status"] == "rejected":
        return
    await session.run(
        "MATCH (a:Entity {id: $src}), (b:Entity {id: $dst}) "
        f"CREATE (a)-[x:{relation_type(r['relation'])}]->(b) SET x += $props",
        src=r["source_id"], dst=r["target_id"],
        props={"id": str(r["_id"]), "case_id": r["case_id"], "status": r["status"],
               "confidence": r.get("confidence", ""), "description": r.get("description", "")},
    )


# ---------- Sync helpers (called after every MongoDB change; never crash the request) ----------
async def sync_entity(e: dict) -> None:
    try:
        async with driver.session() as session:
            if e.get("status") == "merged":
                await session.run("MATCH (n:Entity {id: $id}) DETACH DELETE n", id=str(e["_id"]))
            else:
                await _write_entity(session, e)
    except Exception as err:
        log.warning("Neo4j sync failed for entity %s: %s (use 'Resync graph')", e.get("_id"), err)


async def delete_entity(entity_id: str) -> None:
    try:
        async with driver.session() as session:
            await session.run("MATCH (n:Entity {id: $id}) DETACH DELETE n", id=entity_id)
    except Exception as err:
        log.warning("Neo4j delete failed for entity %s: %s", entity_id, err)


async def sync_relationship(r: dict) -> None:
    try:
        async with driver.session() as session:
            await _write_relationship(session, r)
    except Exception as err:
        log.warning("Neo4j sync failed for relationship %s: %s", r.get("_id"), err)


async def delete_relationship(rel_id: str) -> None:
    try:
        async with driver.session() as session:
            await session.run("MATCH ()-[x {id: $id}]-() DELETE x", id=rel_id)
    except Exception as err:
        log.warning("Neo4j delete failed for relationship %s: %s", rel_id, err)


async def rebuild_case(case_id: str, entities: list[dict], relationships: list[dict]) -> None:
    """Throw away this case's graph and copy it again from MongoDB (raises if Neo4j is down)."""
    async with driver.session() as session:
        await session.run("MATCH (n:Entity {case_id: $cid}) DETACH DELETE n", cid=case_id)
        for e in entities:
            if e.get("status") != "merged":
                await _write_entity(session, e)
        for r in relationships:
            await _write_relationship(session, r)


async def delete_case_graph(case_id: str) -> None:
    async with driver.session() as session:
        await session.run("MATCH (n:Entity {case_id: $cid}) DETACH DELETE n", cid=case_id)


# ---------- Graph questions ----------
async def get_case_graph(case_id: str) -> dict:
    """The case graph as {nodes, links} for the React graph view."""
    async with driver.session() as session:
        result = await session.run(
            "MATCH (n:Entity {case_id: $cid}) RETURN n.id AS id, n.name AS name, n.type AS type, "
            "n.role AS role, n.poi AS poi, n.confidence AS confidence",
            cid=case_id,
        )
        nodes = [record.data() async for record in result]
        result = await session.run(
            "MATCH (a:Entity {case_id: $cid})-[r]->(b:Entity {case_id: $cid}) "
            "RETURN r.id AS id, a.id AS source, b.id AS target, type(r) AS relation, "
            "r.status AS status, r.confidence AS confidence, r.description AS description",
            cid=case_id,
        )
        links = [record.data() async for record in result]
    return {"nodes": nodes, "links": links}


async def shortest_path(case_id: str, from_id: str, to_id: str, max_hops: int = 6) -> dict | None:
    """How are two entities connected? Returns the chain of entity ids + relationship ids."""
    async with driver.session() as session:
        result = await session.run(
            "MATCH (a:Entity {id: $a, case_id: $cid}), (b:Entity {id: $b, case_id: $cid}), "
            f"p = shortestPath((a)-[*..{int(max_hops)}]-(b)) "
            "RETURN [n IN nodes(p) | n.id] AS node_ids, [r IN relationships(p) | r.id] AS link_ids",
            a=from_id, b=to_id, cid=case_id,
        )
        record = await result.single()
    return record.data() if record else None


async def neighbourhood(entity_id: str, hops: int = 2) -> list[str]:
    """Ids of everything within `hops` steps of an entity (used to focus the graph view)."""
    async with driver.session() as session:
        result = await session.run(
            f"MATCH (a:Entity {{id: $id}})-[*1..{int(hops)}]-(b:Entity) RETURN DISTINCT b.id AS id",
            id=entity_id,
        )
        return [record["id"] async for record in result]


async def find_cross_case_links(case_id: str) -> list[dict]:
    """People/places/vehicles in this case whose name (or alias) also appears in OTHER cases.
    The first step towards multi-case linkage analysis."""
    async with driver.session() as session:
        result = await session.run(
            "MATCH (a:Entity {case_id: $cid}), (b:Entity) "
            "WHERE b.case_id <> $cid AND a.type = b.type "
            "AND a.type IN ['person', 'vehicle', 'location', 'organization', 'phone'] "
            "AND (toLower(a.name) = toLower(b.name) "
            "     OR toLower(a.name) IN [x IN coalesce(b.aliases, []) | toLower(x)] "
            "     OR toLower(b.name) IN [x IN coalesce(a.aliases, []) | toLower(x)]) "
            "RETURN a.id AS entity_id, a.name AS name, a.type AS type, b.name AS other_name, "
            "b.case_id AS other_case_id",
            cid=case_id,
        )
        return [record.data() async for record in result]
