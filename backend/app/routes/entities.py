"""Entity register of a case (people, vehicles, objects, places...): create, edit, merge,
see everything about one entity, and let the AI propose entities from the statements."""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pymongo import ReturnDocument

from app.db import mongo
from app.deps import change_reason, get_current_user
from app.models.ai import StatementExtraction
from app.models.detection import detection_out
from app.models.entity import EntityCreate, EntityOut, EntityUpdate, MergeRequest, entity_out, relationship_out
from app.models.event import event_out
from app.models.lead import lead_out
from app.services import audit, entities, graph, llm
from app.services.case_context import build_context, get_case_or_404, load_case_data
from app.services.grounding import ref_to_id, resolve
from app.services.pipeline import clean_sort_key

router = APIRouter(tags=["entities"], dependencies=[Depends(get_current_user)])


@router.get("/cases/{case_id}/entities", response_model=list[EntityOut])
async def list_entities(case_id: str, include_merged: bool = Query(False)):
    query: dict = {"case_id": case_id}
    if not include_merged:
        query["status"] = "active"
    docs = await mongo.entities.find(query).sort([("person_of_interest", -1), ("type", 1), ("name", 1)]).to_list()
    pics = await entities.avatars(docs)
    return [entity_out(d, pics.get(d.get("avatar_detection_id") or "")) for d in docs]


@router.post("/cases/{case_id}/entities", response_model=EntityOut, status_code=status.HTTP_201_CREATED)
async def create_entity(case_id: str, body: EntityCreate,
                        user: dict = Depends(get_current_user), reason: str = Depends(change_reason)):
    case_id = str((await get_case_or_404(case_id))["_id"])
    doc = await entities.create_entity(case_id, body.model_dump(mode="json"), user, origin="manual", reason=reason)
    return entity_out(doc)


@router.get("/entities/{entity_id}")
async def entity_detail(entity_id: str):
    """Everything about one entity: where it was detected, relationships, timeline, mentions, leads, history."""
    e = await entities.get_entity(entity_id)
    cid, eid = e["case_id"], entity_id
    statements = await mongo.statements.find({"case_id": cid}).to_list()
    rels = await mongo.relationships.find({"case_id": cid, "$or": [{"source_id": eid}, {"target_id": eid}]}).to_list()
    history = await mongo.audit_log.find(
        {"$or": [{"target.id": eid}, {"meta.entity_id": eid}, {"meta.other_entity_id": eid}, {"meta.merged_ids": eid}]}
    ).sort("seq", -1).limit(50).to_list()
    pics = await entities.avatars([e])
    return {
        "entity": entity_out(e, pics.get(e.get("avatar_detection_id") or "")),
        "detections": [detection_out(d) for d in await mongo.detections.find({"entity_id": eid}).to_list()],
        "relationships": [relationship_out(r) for r in rels],
        "events": [event_out(ev) for ev in await mongo.events.find({"actor_ids": eid, "status": {"$ne": "rejected"}})
                   .sort("occurred_at", 1).to_list()],
        "statements_given": [{"id": str(s["_id"]), "person_name": s["person_name"], "role": s["role"]}
                             for s in statements if s.get("entity_id") == eid],
        "mentions": entities.mentions(e, statements),
        "leads": [lead_out(l) for l in await mongo.leads.find({"entity_ids": eid}).to_list()],
        "history": [audit.entry_out(h) for h in history],
    }


@router.put("/entities/{entity_id}", response_model=EntityOut)
async def update_entity(entity_id: str, body: EntityUpdate,
                        user: dict = Depends(get_current_user), reason: str = Depends(change_reason)):
    before = await entities.get_entity(entity_id)
    changes = {k: v for k, v in body.model_dump(mode="json", exclude_unset=True).items() if v is not None}
    if not changes:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No fields to update")
    changes["updated_at"] = datetime.now(timezone.utc)
    doc = await mongo.entities.find_one_and_update({"_id": before["_id"]}, {"$set": changes},
                                                   return_document=ReturnDocument.AFTER)
    await audit.record(user, "entity.update", doc["case_id"], "entity", entity_id, f'Edited "{doc["name"]}"',
                       changes=audit.diff(before, doc, list(body.model_fields_set)), reason=reason)
    await graph.sync_entity(doc)
    return entity_out(doc)


@router.delete("/entities/{entity_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_entity(entity_id: str, user: dict = Depends(get_current_user), reason: str = Depends(change_reason)):
    """Remove a wrong entity. Its detections go back to the review queue."""
    e = await entities.get_entity(entity_id)
    if e["created_by"]["id"] != str(user["_id"]):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the officer who created this entity can delete it (you can merge it instead)")
    await mongo.detections.update_many({"entity_id": entity_id}, {"$set": {"status": "pending", "entity_id": None, "link_confidence": None}})
    await mongo.relationships.delete_many({"$or": [{"source_id": entity_id}, {"target_id": entity_id}]})
    await mongo.events.update_many({"actor_ids": entity_id}, {"$pull": {"actor_ids": entity_id}})
    await mongo.leads.update_many({"entity_ids": entity_id}, {"$pull": {"entity_ids": entity_id}})
    await mongo.statements.update_many({"entity_id": entity_id}, {"$set": {"entity_id": None}})
    await mongo.entities.delete_one({"_id": e["_id"]})
    await graph.delete_entity(entity_id)
    await audit.record(user, "entity.delete", e["case_id"], "entity", entity_id, f'Deleted {e["type"]} "{e["name"]}"', reason=reason)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/entities/{entity_id}/merge", response_model=EntityOut)
async def merge_entities(entity_id: str, body: MergeRequest,
                         user: dict = Depends(get_current_user), reason: str = Depends(change_reason)):
    target = await entities.get_entity(entity_id)
    if target["status"] != "active":
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "This entity was itself merged")
    return entity_out(await entities.merge(target, body.source_ids, user, reason))


# ---------- AI: propose entities, relationships and events from the statements ----------
@router.post("/cases/{case_id}/extract")
async def extract_from_statements(case_id: str, user: dict = Depends(get_current_user)):
    """One AI call reads the statements (and evidence analyses) and PROPOSES:
    - entities (unverified), reusing existing ones instead of creating duplicates
    - relationships (status 'suggested')
    - timeline events (status 'suggested')
    Officers then confirm or reject each proposal."""
    data = await load_case_data(case_id)
    if not data.statements and not any(e.get("analysis") for e in data.evidence):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Add statements (or process some evidence) first")
    cid = str(data.case["_id"])
    text, refs = build_context(data)
    prompt = f"""{text}

From the STATEMENTS and evidence analyses above, extract:
1. ENTITIES: every person, vehicle, weapon, object, location, organization, document and phone
   number that matters. If it is already in the entity register, set existing_ref to its N-ref
   (do not create a duplicate). Merge spellings of the same name ("Ravi" / "Ravi Kumar") into one
   entity and list the other spellings as aliases. Do NOT create entities for unidentified
   detections (D-refs) - officers identify those themselves.
2. RELATIONSHIPS between entities (who knows whom, who owns what, who works where, who was where).
3. EVENTS: every action with a time or a clear order (who did what, where, when).
Cite the S/E refs each relationship and event comes from."""
    result = await llm.generate_json(prompt, StatementExtraction)
    now = datetime.now(timezone.utc)
    counts = {"entities_created": 0, "entities_reused": 0, "relationships": 0, "events": 0}

    # 1. Entities: reuse or create (unverified)
    name_to_id: dict[str, str] = {}
    for item in result.entities:
        existing_id = ref_to_id(item.existing_ref, refs, "entity") if item.existing_ref else None
        e = await entities.get_entity(existing_id) if existing_id else None
        if e is None:
            for n in [item.name, *item.aliases]:
                e = await entities.find_by_name(cid, n, item.type)
                if e:
                    break
        if e is None:
            e = await entities.create_entity(cid, {
                "name": item.name, "type": item.type, "role": item.role, "description": item.description,
                "aliases": [a for a in item.aliases if entities.normalize(a) != entities.normalize(item.name)],
            }, user, origin="ai")
            counts["entities_created"] += 1
        else:
            new_aliases = [a for a in [item.name, *item.aliases]
                           if entities.normalize(a) not in {entities.normalize(n) for n in entities.all_names(e)}]
            if new_aliases:
                await mongo.entities.update_one({"_id": e["_id"]}, {"$addToSet": {"aliases": {"$each": new_aliases}}})
            counts["entities_reused"] += 1
        for n in [item.name, *item.aliases]:
            name_to_id[entities.normalize(n)] = str(e["_id"])

    async def find_id(name_or_ref: str) -> str | None:
        return (ref_to_id(name_or_ref, refs, "entity") or name_to_id.get(entities.normalize(name_or_ref))
                or str((await entities.find_by_name(cid, name_or_ref) or {}).get("_id", "")) or None)

    # 2. Relationships (skip ones that already exist, including ones an officer rejected)
    for r in result.relationships:
        src, dst = await find_id(r.source), await find_id(r.target)
        rel = graph.relation_type(r.relation)
        if not src or not dst or src == dst:
            continue
        if await mongo.relationships.find_one({"case_id": cid, "source_id": src, "target_id": dst, "relation": rel}):
            continue
        cites, _ = resolve(r.citations, refs)
        doc = {"case_id": cid, "source_id": src, "target_id": dst, "relation": rel, "description": r.description,
               "confidence": "possible", "ai_confidence": r.confidence, "status": "suggested", "origin": "ai",
               "citations": cites, "created_by": entities.by(user), "created_at": now, "updated_at": now}
        doc["_id"] = (await mongo.relationships.insert_one(doc)).inserted_id
        await graph.sync_relationship(doc)
        counts["relationships"] += 1

    # 3. Events (skip duplicates of existing ones)
    for ev in result.events:
        when = clean_sort_key(ev.sort_key)
        title = ev.action.strip()[:300]
        if await mongo.events.find_one({"case_id": cid, "occurred_at": when, "title": title}):
            continue
        cites, _ = resolve(ev.citations, refs)
        actor_ids = [i for i in [await find_id(a) for a in ev.actors] if i]
        await mongo.events.insert_one({
            "case_id": cid, "occurred_at": when, "time_text": ev.time_text,
            "precision": "approximate" if when else "unknown", "title": title, "description": "",
            "actor_ids": list(dict.fromkeys(actor_ids)),
            "actor_names": [a for a in ev.actors if not await find_id(a)],
            "location": ev.location, "location_entity_id": None,
            "evidence_ids": [c["id"] for c in cites if c["kind"] == "evidence"],
            "statement_ids": [c["id"] for c in cites if c["kind"] == "statement"], "detection_ids": [],
            "confidence": ev.confidence, "notes": "", "source": "ai_statement", "status": "suggested",
            "citations": cites, "created_by": entities.by(user), "created_at": now, "updated_at": now,
        })
        counts["events"] += 1

    await audit.record(user, "ai.extract", cid, "case", cid,
                       f'AI extraction proposed {counts["entities_created"]} new entities, '
                       f'{counts["relationships"]} relationships, {counts["events"]} events', meta=llm.ai_meta())
    return counts
