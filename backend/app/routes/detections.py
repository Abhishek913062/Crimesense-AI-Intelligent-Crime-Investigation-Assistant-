"""Human-in-the-loop review of AI detections: label, link, correct or reject each one."""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.db import mongo
from app.deps import change_reason, get_current_user, parse_object_id
from app.models.detection import DetectionOut, DetectionReject, DetectionResolve, DetectionStatus, DetectionUpdate, detection_out
from app.services import audit, entities

router = APIRouter(tags=["detections"], dependencies=[Depends(get_current_user)])


async def _get(detection_id: str) -> dict:
    doc = await mongo.detections.find_one({"_id": parse_object_id(detection_id)})
    if doc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Detection not found")
    return doc


async def _refresh_evidence_review(evidence_id: str) -> None:
    """When nothing is pending any more, the evidence moves from 'in review' to ready-to-verify."""
    pending = await mongo.detections.count_documents({"evidence_id": evidence_id, "status": "pending"})
    if pending == 0:
        await mongo.evidence.update_one(
            {"_id": parse_object_id(evidence_id), "review_status": "unreviewed"}, {"$set": {"review_status": "in_review"}}
        )


@router.get("/cases/{case_id}/detections", response_model=list[DetectionOut])
async def list_detections(case_id: str, status_: DetectionStatus | None = Query(None, alias="status"),
                          evidence_id: str | None = None, entity_id: str | None = None):
    query: dict = {"case_id": case_id}
    if status_:
        query["status"] = status_
    if evidence_id:
        query["evidence_id"] = evidence_id
    if entity_id:
        query["entity_id"] = entity_id
    cursor = mongo.detections.find(query).sort([("evidence_id", 1), ("temp_id", 1)])
    return [detection_out(d) async for d in cursor]


@router.post("/detections/{detection_id}/resolve", response_model=DetectionOut)
async def resolve(detection_id: str, body: DetectionResolve,
                  user: dict = Depends(get_current_user), reason: str = Depends(change_reason)):
    """Label a detection: 'FACE_001 is Kiran'. Link to an existing entity or create a new one."""
    det = await _get(detection_id)
    if body.entity_id:
        entity = await entities.get_entity(body.entity_id, det["case_id"])
        if entity["status"] != "active":
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "That entity was merged into another one")
    elif body.new_entity:
        data = body.new_entity.model_dump(mode="json")
        entity = await entities.create_entity(det["case_id"], data, user, origin="detection", reason=reason,
                                              avatar_detection_id=detection_id if det.get("box") else None)
    else:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Choose an existing entity or give a name for a new one")
    updated = await entities.link_detection(det, entity, body.confidence, body.notes, user, reason)
    await _refresh_evidence_review(det["evidence_id"])
    return detection_out(updated)


@router.put("/detections/{detection_id}", response_model=DetectionOut)
async def correct(detection_id: str, body: DetectionUpdate,
                  user: dict = Depends(get_current_user), reason: str = Depends(change_reason)):
    """Fix what the AI got wrong. The AI's first answer is kept in `original`."""
    det = await _get(detection_id)
    changes = {k: v for k, v in body.model_dump(mode="json", exclude_unset=True).items() if v is not None}
    if not changes:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No fields to update")
    if set(changes) - {"notes"}:
        changes["corrected"] = True
        if not det.get("original"):
            changes["original"] = {k: det[k] for k in ("kind", "label", "description", "attributes")}
    await mongo.detections.update_one({"_id": det["_id"]}, {"$set": changes})
    await audit.record(user, "detection.correct", det["case_id"], "detection", detection_id,
                       f'Corrected {det["temp_id"]}', changes=audit.diff(det, {**det, **changes}, list(body.model_fields_set)),
                       reason=reason)
    return detection_out(await _get(detection_id))


@router.post("/detections/{detection_id}/reject", response_model=DetectionOut)
async def reject(detection_id: str, body: DetectionReject,
                 user: dict = Depends(get_current_user), reason: str = Depends(change_reason)):
    """False detection (or not relevant)."""
    det = await _get(detection_id)
    changes = {"status": "rejected", "entity_id": None, "link_confidence": None,
               "reviewed_by": entities.by(user), "reviewed_at": datetime.now(timezone.utc)}
    if body.notes:
        changes["notes"] = body.notes
    await mongo.detections.update_one({"_id": det["_id"]}, {"$set": changes})
    await audit.record(user, "detection.reject", det["case_id"], "detection", detection_id,
                       f'Rejected {det["temp_id"]} ("{det["label"]}")', reason=reason or body.notes)
    await _refresh_evidence_review(det["evidence_id"])
    return detection_out(await _get(detection_id))


@router.post("/detections/{detection_id}/reset", response_model=DetectionOut)
async def reset(detection_id: str, user: dict = Depends(get_current_user), reason: str = Depends(change_reason)):
    """Undo a label or rejection: back to the review queue."""
    det = await _get(detection_id)
    if det.get("entity_id"):
        await mongo.events.update_many({"detection_ids": detection_id}, {"$pull": {"actor_ids": det["entity_id"]}})
    await mongo.detections.update_one({"_id": det["_id"]}, {"$set": {
        "status": "pending", "entity_id": None, "link_confidence": None, "reviewed_by": None, "reviewed_at": None}})
    await audit.record(user, "detection.reset", det["case_id"], "detection", detection_id,
                       f'Sent {det["temp_id"]} back to review (was {det["status"]})', reason=reason,
                       meta={"previous_entity_id": det.get("entity_id")})
    return detection_out(await _get(detection_id))
