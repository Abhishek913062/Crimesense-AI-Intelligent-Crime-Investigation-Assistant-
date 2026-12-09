"""Relationships between entities + the Neo4j graph view (path finder, cross-case links)."""
from datetime import datetime, timezone

from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Response, status
from pymongo import ReturnDocument

from app.db import mongo
from app.deps import change_reason, get_current_user, parse_object_id
from app.models.entity import RelationshipCreate, RelationshipOut, RelationshipUpdate, relationship_out
from app.services import audit, entities, graph
from app.services.case_context import get_case_or_404

router = APIRouter(tags=["relationships"], dependencies=[Depends(get_current_user)])


async def _get(rel_id: str) -> dict:
    doc = await mongo.relationships.find_one({"_id": parse_object_id(rel_id)})
    if doc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Relationship not found")
    return doc


async def _names(*ids: str) -> list[str]:
    docs = {str(d["_id"]): d["name"] async for d in mongo.entities.find({"_id": {"$in": entities.oid_list(list(ids))}})}
    return [docs.get(i, "?") for i in ids]


@router.get("/cases/{case_id}/relationships", response_model=list[RelationshipOut])
async def list_relationships(case_id: str):
    return [relationship_out(r) async for r in mongo.relationships.find({"case_id": case_id}).sort("created_at", 1)]


@router.post("/cases/{case_id}/relationships", response_model=RelationshipOut, status_code=status.HTTP_201_CREATED)
async def create_relationship(case_id: str, body: RelationshipCreate,
                              user: dict = Depends(get_current_user), reason: str = Depends(change_reason)):
    case_id = str((await get_case_or_404(case_id))["_id"])
    if body.source_id == body.target_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Choose two different entities")
    for eid in (body.source_id, body.target_id):
        await entities.get_entity(eid, case_id)
    now = datetime.now(timezone.utc)
    doc = {**body.model_dump(), "relation": graph.relation_type(body.relation), "case_id": case_id,
           "origin": "manual", "ai_confidence": None, "citations": [],
           "created_by": entities.by(user), "created_at": now, "updated_at": now}
    doc["_id"] = (await mongo.relationships.insert_one(doc)).inserted_id
    a, b = await _names(body.source_id, body.target_id)
    await audit.record(user, "relationship.create", case_id, "relationship", str(doc["_id"]),
                       f'{a} → {doc["relation"]} → {b}', reason=reason,
                       meta={"entity_id": body.source_id, "other_entity_id": body.target_id})
    await graph.sync_relationship(doc)
    return relationship_out(doc)


@router.put("/relationships/{rel_id}", response_model=RelationshipOut)
async def update_relationship(rel_id: str, body: RelationshipUpdate,
                              user: dict = Depends(get_current_user), reason: str = Depends(change_reason)):
    """Edit, confirm or reject (AI suggestions start as 'suggested')."""
    before = await _get(rel_id)
    changes = {k: v for k, v in body.model_dump(exclude_unset=True).items() if v is not None}
    if not changes:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No fields to update")
    if "relation" in changes:
        changes["relation"] = graph.relation_type(changes["relation"])
    changes["updated_at"] = datetime.now(timezone.utc)
    doc = await mongo.relationships.find_one_and_update({"_id": before["_id"]}, {"$set": changes},
                                                        return_document=ReturnDocument.AFTER)
    a, b = await _names(doc["source_id"], doc["target_id"])
    verb = {"confirmed": "Confirmed", "rejected": "Rejected"}.get(changes.get("status"), "Edited")
    await audit.record(user, "relationship.update", doc["case_id"], "relationship", rel_id,
                       f'{verb} {a} → {doc["relation"]} → {b}', changes=audit.diff(before, doc, list(body.model_fields_set)),
                       reason=reason, meta={"entity_id": doc["source_id"], "other_entity_id": doc["target_id"]})
    await graph.sync_relationship(doc)
    return relationship_out(doc)


@router.delete("/relationships/{rel_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_relationship(rel_id: str, user: dict = Depends(get_current_user), reason: str = Depends(change_reason)):
    doc = await _get(rel_id)
    await mongo.relationships.delete_one({"_id": doc["_id"]})
    a, b = await _names(doc["source_id"], doc["target_id"])
    await audit.record(user, "relationship.delete", doc["case_id"], "relationship", rel_id,
                       f'Deleted {a} → {doc["relation"]} → {b}', reason=reason,
                       meta={"entity_id": doc["source_id"], "other_entity_id": doc["target_id"]})
    await graph.delete_relationship(rel_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------- Graph (read from Neo4j) ----------
def _neo4j_error(e: Exception) -> HTTPException:
    return HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, f"Neo4j is not available: {e}")


@router.get("/cases/{case_id}/graph")
async def get_graph(case_id: str):
    await get_case_or_404(case_id)
    try:
        data = await graph.get_case_graph(case_id)
        links = await graph.find_cross_case_links(case_id)
    except Exception as e:
        raise _neo4j_error(e)
    # Add case numbers to the cross-case links (Neo4j only knows the case id)
    numbers = {str(c["_id"]): c["case_number"] async for c in mongo.cases.find(
        {"_id": {"$in": [ObjectId(l["other_case_id"]) for l in links if ObjectId.is_valid(l["other_case_id"])]}},
        {"case_number": 1})}
    data["cross_case_links"] = [{**l, "other_case_number": numbers.get(l["other_case_id"], "?")} for l in links
                                if l["other_case_id"] in numbers]
    # Mongo and Neo4j should agree; if not, the UI offers "Resync graph"
    data["in_sync"] = len(data["nodes"]) == await mongo.entities.count_documents({"case_id": case_id, "status": "active"})
    return data


@router.post("/cases/{case_id}/graph/resync")
async def resync_graph(case_id: str, user: dict = Depends(get_current_user)):
    """Copy the case's entities + relationships from MongoDB to Neo4j again."""
    await get_case_or_404(case_id)
    try:
        await graph.rebuild_case(
            case_id,
            await mongo.entities.find({"case_id": case_id, "status": "active"}).to_list(),
            await mongo.relationships.find({"case_id": case_id}).to_list(),
        )
    except Exception as e:
        raise _neo4j_error(e)
    await audit.record(user, "graph.resync", case_id, "case", case_id, "Rebuilt the Neo4j graph from MongoDB")
    return await get_graph(case_id)


@router.get("/cases/{case_id}/graph/path")
async def find_path(case_id: str, from_id: str, to_id: str):
    """Shortest chain of relationships between two entities (Neo4j shortestPath)."""
    try:
        path = await graph.shortest_path(case_id, from_id, to_id)
    except Exception as e:
        raise _neo4j_error(e)
    return path or {"node_ids": [], "link_ids": []}


@router.get("/entities/{entity_id}/neighbourhood")
async def neighbourhood(entity_id: str, hops: int = 2):
    try:
        return {"ids": await graph.neighbourhood(entity_id, max(1, min(hops, 4)))}
    except Exception as e:
        raise _neo4j_error(e)
