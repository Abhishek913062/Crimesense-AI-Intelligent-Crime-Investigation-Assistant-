"""Timeline reconstruction engine: events entered by officers, read from file metadata, or
suggested by the AI - all in one chronological timeline - plus AI alibi checking."""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pymongo import ReturnDocument

from app.db import mongo
from app.deps import change_reason, get_current_user, parse_object_id
from app.models.ai import AlibiReport, AnalysisOut
from app.models.event import EventCreate, EventOut, EventStatus, EventUpdate, event_out
from app.services import audit, entities, llm
from app.services.case_context import build_context, get_analysis, get_case_or_404, load_case_data, save_analysis
from app.services.grounding import ground

router = APIRouter(tags=["timeline"], dependencies=[Depends(get_current_user)])


async def _get(event_id: str) -> dict:
    doc = await mongo.events.find_one({"_id": parse_object_id(event_id)})
    if doc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found")
    return doc


@router.get("/cases/{case_id}/events", response_model=list[EventOut])
async def list_events(case_id: str, status_: EventStatus | None = Query(None, alias="status"), entity_id: str | None = None):
    query: dict = {"case_id": case_id}
    if status_:
        query["status"] = status_
    if entity_id:
        query["actor_ids"] = entity_id
    # Chronological; events without a time ("") go last
    docs = await mongo.events.find(query).sort([("occurred_at", 1), ("created_at", 1)]).to_list()
    docs.sort(key=lambda d: (d.get("occurred_at") or "~"))
    return [event_out(d) for d in docs]


@router.post("/cases/{case_id}/events", response_model=EventOut, status_code=status.HTTP_201_CREATED)
async def create_event(case_id: str, body: EventCreate,
                       user: dict = Depends(get_current_user), reason: str = Depends(change_reason)):
    case_id = str((await get_case_or_404(case_id))["_id"])
    now = datetime.now(timezone.utc)
    doc = {**body.model_dump(mode="json"), "case_id": case_id, "time_text": body.occurred_at, "actor_names": [],
           "detection_ids": [], "source": "manual", "status": "confirmed", "citations": [],
           "created_by": entities.by(user), "created_at": now, "updated_at": now}
    doc["_id"] = (await mongo.events.insert_one(doc)).inserted_id
    await audit.record(user, "event.create", case_id, "event", str(doc["_id"]),
                       f'Timeline: {doc["occurred_at"] or "time unknown"} - {doc["title"]}', reason=reason)
    return event_out(doc)


@router.put("/events/{event_id}", response_model=EventOut)
async def update_event(event_id: str, body: EventUpdate,
                       user: dict = Depends(get_current_user), reason: str = Depends(change_reason)):
    """Edit an event, or confirm/reject an AI suggestion (status)."""
    before = await _get(event_id)
    changes = {k: v for k, v in body.model_dump(mode="json", exclude_unset=True).items()
               if v is not None or k == "location_entity_id"}
    if not changes:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No fields to update")
    if "actor_ids" in changes:
        changes["actor_names"] = []  # the officer has now chosen the real actors
    changes["updated_at"] = datetime.now(timezone.utc)
    doc = await mongo.events.find_one_and_update({"_id": before["_id"]}, {"$set": changes}, return_document=ReturnDocument.AFTER)
    verb = {"confirmed": "Confirmed", "rejected": "Rejected"}.get(changes.get("status"), "Edited")
    await audit.record(user, "event.update", doc["case_id"], "event", event_id, f'{verb} event "{doc["title"]}"',
                       changes=audit.diff(before, doc, list(body.model_fields_set)), reason=reason)
    return event_out(doc)


@router.delete("/events/{event_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_event(event_id: str, user: dict = Depends(get_current_user), reason: str = Depends(change_reason)):
    doc = await _get(event_id)
    await mongo.events.delete_one({"_id": doc["_id"]})
    await audit.record(user, "event.delete", doc["case_id"], "event", event_id, f'Deleted event "{doc["title"]}"', reason=reason)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# ---------- AI alibi checking (uses the reconstructed timeline) ----------
@router.post("/cases/{case_id}/alibis", response_model=AnalysisOut)
async def check_alibis(case_id: str, user: dict = Depends(get_current_user)):
    data = await load_case_data(case_id)
    if not data.statements:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Add statements first")
    text, refs = build_context(data)
    prompt = f"""{text}

Check the alibi of every suspect (and anyone else who says where they were):
is it supported, contradicted, or unverified by the TIMELINE EVENTS, the evidence (incl. CCTV
detections identified by officers) and the other statements? Consider travel time between places.
Confirmed events weigh more than suggested ones. Cite the refs you rely on.
Also list gaps: unexplained time periods or missing information in the timeline."""
    report = await llm.generate_json(prompt, AlibiReport)
    result, dropped = ground(report.model_dump(mode="json"), refs)
    result["dropped_citations"] = dropped
    return await save_analysis(case_id, "alibis", result, user, f"AI alibi check ({len(report.alibis)} people)")


@router.get("/cases/{case_id}/alibis", response_model=AnalysisOut | None)
async def get_alibis(case_id: str):
    return await get_analysis(case_id, "alibis")
