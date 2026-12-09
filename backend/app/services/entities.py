"""Entity resolution: turning AI detections and names into one verified register per case.

Rules (human-in-the-loop):
- The AI may PROPOSE entities (from statements) and detections (from photos/videos).
- Only an officer links a detection to an identity ("FACE_001 is Kiran").
- Duplicates are merged by an officer; nothing is merged automatically.
Every function here writes the audit trail and keeps Neo4j in sync.
"""
import re
from datetime import datetime, timezone

from bson import ObjectId
from fastapi import HTTPException, status

from app.db import mongo
from app.deps import parse_object_id
from app.services import audit, graph


def normalize(name: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s]", " ", name.lower())).strip()


def all_names(entity: dict) -> list[str]:
    return [n for n in [entity["name"], *entity.get("aliases", [])] if n and n.strip()]


def by(user: dict) -> dict:
    return {"id": str(user["_id"]), "name": user["name"]}


async def get_entity(entity_id: str, case_id: str | None = None) -> dict:
    doc = await mongo.entities.find_one({"_id": parse_object_id(entity_id)})
    if doc is None or (case_id and doc["case_id"] != case_id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Entity not found")
    return doc


async def find_by_name(case_id: str, name: str, type_: str | None = None) -> dict | None:
    """An active entity of this case whose name or alias matches (ignoring case/punctuation)."""
    target = normalize(name)
    if not target:
        return None
    query = {"case_id": case_id, "status": "active"}
    if type_:
        query["type"] = type_
    async for e in mongo.entities.find(query):
        if target in (normalize(n) for n in all_names(e)):
            return e
    return None


async def create_entity(case_id: str, data: dict, user: dict, origin: str, reason: str = "",
                        avatar_detection_id: str | None = None) -> dict:
    now = datetime.now(timezone.utc)
    doc = {
        "case_id": case_id, "role": "", "aliases": [], "description": "", "notes": "",
        "attributes": [], "confidence": "unverified", "person_of_interest": False,
        **data,
        "name": data["name"].strip(),
        "origin": origin, "status": "active", "merged_into": None,
        "avatar_detection_id": avatar_detection_id,
        "created_by": by(user), "created_at": now, "updated_at": now,
    }
    doc["_id"] = (await mongo.entities.insert_one(doc)).inserted_id
    await audit.record(user, "entity.create", case_id, "entity", str(doc["_id"]),
                       f'Created {doc["type"]} "{doc["name"]}" ({origin})', reason=reason)
    await graph.sync_entity(doc)
    return doc


async def link_detection(det: dict, entity: dict, confidence: str, notes: str, user: dict, reason: str = "") -> dict:
    """Officer says: this detection IS this entity."""
    entity_id = str(entity["_id"])
    changes = {
        "status": "confirmed", "entity_id": entity_id, "link_confidence": confidence,
        "reviewed_by": by(user), "reviewed_at": datetime.now(timezone.utc),
    }
    if notes:
        changes["notes"] = notes
    await mongo.detections.update_one({"_id": det["_id"]}, {"$set": changes})
    # Events the AI built from this detection now have a real actor
    await mongo.events.update_many(
        {"detection_ids": str(det["_id"])},
        {"$addToSet": {"actor_ids": entity_id}, "$pull": {"actor_names": {"$in": [det["label"], det["temp_id"]]}}},
    )
    # First face/person photo becomes the entity's picture
    if not entity.get("avatar_detection_id") and det.get("box") and det["kind"] in ("face", "person", "vehicle"):
        await mongo.entities.update_one({"_id": entity["_id"]}, {"$set": {"avatar_detection_id": str(det["_id"])}})
    await audit.record(
        user, "detection.label", det["case_id"], "detection", str(det["_id"]),
        f'Labelled {det["temp_id"]} as "{entity["name"]}" ({confidence})',
        changes=audit.diff(det, {**det, **changes}, ["status", "entity_id", "link_confidence", "notes"]),
        reason=reason, meta={"entity_id": entity_id},
    )
    return await mongo.detections.find_one({"_id": det["_id"]})


def _swap(ids: list[str], old: set[str], new: str) -> list[str]:
    """Replace any of the `old` ids with `new`, without duplicates."""
    out = []
    for x in ids:
        x = new if x in old else x
        if x not in out:
            out.append(x)
    return out


async def merge(target: dict, source_ids: list[str], user: dict, reason: str = "") -> dict:
    """Merge duplicate entities INTO `target`. Sources are kept (status=merged) for the audit trail."""
    target_id = str(target["_id"])
    sources = []
    for sid in source_ids:
        s = await get_entity(sid, target["case_id"])
        if str(s["_id"]) == target_id or s["status"] != "active":
            raise HTTPException(status.HTTP_400_BAD_REQUEST, f'"{s["name"]}" cannot be merged')
        sources.append(s)
    old = {str(s["_id"]) for s in sources}
    case_id = target["case_id"]

    # 1. Names of the duplicates become aliases
    aliases = list(target.get("aliases", []))
    for s in sources:
        for n in all_names(s):
            if normalize(n) not in {normalize(a) for a in [target["name"], *aliases]}:
                aliases.append(n)
    notes = "\n".join(filter(None, [target.get("notes", "")] + [s.get("notes", "") for s in sources]))
    await mongo.entities.update_one({"_id": target["_id"]}, {"$set": {
        "aliases": aliases, "notes": notes, "updated_at": datetime.now(timezone.utc),
        "person_of_interest": target.get("person_of_interest") or any(s.get("person_of_interest") for s in sources),
    }})

    # 2. Move everything that pointed at a duplicate
    await mongo.detections.update_many({"entity_id": {"$in": list(old)}}, {"$set": {"entity_id": target_id}})
    await mongo.statements.update_many({"entity_id": {"$in": list(old)}}, {"$set": {"entity_id": target_id}})
    for field in ("source_id", "target_id"):
        await mongo.relationships.update_many({field: {"$in": list(old)}}, {"$set": {field: target_id}})
    # A relationship from the entity to itself makes no sense after a merge
    await mongo.relationships.delete_many({"case_id": case_id, "$expr": {"$eq": ["$source_id", "$target_id"]}})
    async for ev in mongo.events.find({"case_id": case_id, "actor_ids": {"$in": list(old)}}):
        await mongo.events.update_one({"_id": ev["_id"]}, {"$set": {"actor_ids": _swap(ev["actor_ids"], old, target_id)}})
    async for lead in mongo.leads.find({"case_id": case_id, "entity_ids": {"$in": list(old)}}):
        await mongo.leads.update_one({"_id": lead["_id"]}, {"$set": {"entity_ids": _swap(lead["entity_ids"], old, target_id)}})

    # 3. Mark the duplicates as merged (not deleted: the history stays readable)
    await mongo.entities.update_many({"_id": {"$in": [s["_id"] for s in sources]}},
                                     {"$set": {"status": "merged", "merged_into": target_id}})
    await audit.record(user, "entity.merge", case_id, "entity", target_id,
                       f'Merged {", ".join(repr(s["name"]) for s in sources)} into "{target["name"]}"',
                       reason=reason, meta={"merged_ids": list(old)})
    await rebuild_graph(case_id)
    return await mongo.entities.find_one({"_id": target["_id"]})


async def rebuild_graph(case_id: str) -> None:
    """Copy the case's entities + relationships to Neo4j again (best effort)."""
    try:
        await graph.rebuild_case(
            case_id,
            await mongo.entities.find({"case_id": case_id, "status": "active"}).to_list(),
            await mongo.relationships.find({"case_id": case_id}).to_list(),
        )
    except Exception:
        pass  # Neo4j down: MongoDB is still correct, "Resync graph" fixes it later


def mentions(entity: dict, statements: list[dict], width: int = 80) -> list[dict]:
    """Statements that mention the entity by name or alias, with a short snippet."""
    patterns = [re.compile(rf"\b{re.escape(n.strip())}\b", re.IGNORECASE) for n in all_names(entity) if len(n.strip()) >= 3]
    found = []
    for s in statements:
        if s.get("entity_id") == str(entity["_id"]):
            continue  # it's their own statement
        for p in patterns:
            m = p.search(s["content"])
            if m:
                start, end = max(m.start() - width, 0), min(m.end() + width, len(s["content"]))
                found.append({"statement_id": str(s["_id"]), "person_name": s["person_name"], "role": s["role"],
                              "matched": m.group(0), "snippet": ("…" if start else "") + s["content"][start:end] + ("…" if end < len(s["content"]) else "")})
                break
    return found


async def ensure_speaker_entity(case_id: str, statement: dict, user: dict) -> str:
    """The person who gave a statement is a known identity: link (or create) their entity."""
    role = statement["role"]
    entity = await find_by_name(case_id, statement["person_name"], "person")
    if entity is None:
        entity = await create_entity(
            case_id, {"name": statement["person_name"], "type": "person", "role": role, "confidence": "probable"},
            user, origin="statement",
        )
    elif not entity.get("role"):
        await mongo.entities.update_one({"_id": entity["_id"]}, {"$set": {"role": role}})
    return str(entity["_id"])


def oid_list(ids: list[str]) -> list[ObjectId]:
    return [ObjectId(i) for i in ids if ObjectId.is_valid(i)]


async def avatars(docs: list[dict]) -> dict[str, dict]:
    """{detection_id: {evidence_id, box, width, height}} for the entities' picture detections."""
    ids = [d["avatar_detection_id"] for d in docs if d.get("avatar_detection_id")]
    if not ids:
        return {}
    dets = await mongo.detections.find({"_id": {"$in": oid_list(ids)}}, {"evidence_id": 1, "box": 1}).to_list()
    sizes = {str(e["_id"]): e.get("metadata") or {} async for e in mongo.evidence.find(
        {"_id": {"$in": oid_list([d["evidence_id"] for d in dets])}}, {"metadata": 1})}
    return {str(d["_id"]): {"evidence_id": d["evidence_id"], "box": d["box"],
                            "width": sizes.get(d["evidence_id"], {}).get("width"),
                            "height": sizes.get(d["evidence_id"], {}).get("height")} for d in dets}
