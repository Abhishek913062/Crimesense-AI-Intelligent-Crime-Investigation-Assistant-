"""Leads = investigation tasks. Created by officers, or with one click from an AI recommendation,
correlation or insight (the AI's citations are copied, so the lead shows WHY it exists)."""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pymongo import ReturnDocument

from app.db import mongo
from app.deps import change_reason, get_current_user, parse_object_id
from app.models.lead import LeadCreate, LeadOut, LeadUpdate, lead_out
from app.services import audit, entities
from app.services.case_context import get_case_or_404

router = APIRouter(tags=["leads"], dependencies=[Depends(get_current_user)])

PRIORITY = {"high": 0, "medium": 1, "low": 2}
STATUS = {"in_progress": 0, "open": 1, "done": 2, "dismissed": 3}


async def _officer(user_id: str | None) -> dict | None:
    if not user_id:
        return None
    u = await mongo.users.find_one({"_id": parse_object_id(user_id)})
    if u is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Assigned officer not found")
    return {"id": str(u["_id"]), "name": u["name"]}


async def _get(lead_id: str) -> dict:
    doc = await mongo.leads.find_one({"_id": parse_object_id(lead_id)})
    if doc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Lead not found")
    return doc


@router.get("/officers")
async def officers():
    """All officers, for the 'assign to' list."""
    return [{"id": str(u["_id"]), "name": u["name"], "badge_number": u["badge_number"]}
            async for u in mongo.users.find({}, {"name": 1, "badge_number": 1}).sort("name", 1)]


@router.get("/cases/{case_id}/leads", response_model=list[LeadOut])
async def list_leads(case_id: str):
    docs = await mongo.leads.find({"case_id": case_id}).to_list()
    docs.sort(key=lambda d: (STATUS[d["status"]], PRIORITY[d["priority"]], d["created_at"]))
    return [lead_out(d) for d in docs]


@router.post("/cases/{case_id}/leads", response_model=LeadOut, status_code=status.HTTP_201_CREATED)
async def create_lead(case_id: str, body: LeadCreate, user: dict = Depends(get_current_user), reason: str = Depends(change_reason)):
    case_id = str((await get_case_or_404(case_id))["_id"])
    now = datetime.now(timezone.utc)
    data = body.model_dump(mode="json", exclude={"assigned_to_id"})
    doc = {**data, "case_id": case_id, "status": "open", "assigned_to": await _officer(body.assigned_to_id),
           "outcome": "", "created_by": entities.by(user), "created_at": now, "updated_at": now}
    doc["_id"] = (await mongo.leads.insert_one(doc)).inserted_id
    await audit.record(user, "lead.create", case_id, "lead", str(doc["_id"]),
                       f'New lead ({doc["priority"]}, from {doc["source"]}): {doc["title"]}', reason=reason)
    return lead_out(doc)


@router.put("/leads/{lead_id}", response_model=LeadOut)
async def update_lead(lead_id: str, body: LeadUpdate, user: dict = Depends(get_current_user), reason: str = Depends(change_reason)):
    before = await _get(lead_id)
    changes = {k: v for k, v in body.model_dump(mode="json", exclude_unset=True).items()
               if v is not None or k in ("due_date", "assigned_to_id")}
    if "assigned_to_id" in changes:
        changes["assigned_to"] = await _officer(changes.pop("assigned_to_id"))
    if not changes:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No fields to update")
    changes["updated_at"] = datetime.now(timezone.utc)
    doc = await mongo.leads.find_one_and_update({"_id": before["_id"]}, {"$set": changes}, return_document=ReturnDocument.AFTER)
    summary = f'Lead "{doc["title"]}" → {doc["status"]}' if "status" in changes else f'Edited lead "{doc["title"]}"'
    await audit.record(user, "lead.update", doc["case_id"], "lead", lead_id, summary,
                       changes=audit.diff(before, doc, [k for k in changes if k != "updated_at"]), reason=reason)
    return lead_out(doc)


@router.delete("/leads/{lead_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_lead(lead_id: str, user: dict = Depends(get_current_user), reason: str = Depends(change_reason)):
    doc = await _get(lead_id)
    if doc["created_by"]["id"] != str(user["_id"]):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the officer who created this lead can delete it (you can dismiss it)")
    await mongo.leads.delete_one({"_id": doc["_id"]})
    await audit.record(user, "lead.delete", doc["case_id"], "lead", lead_id, f'Deleted lead "{doc["title"]}"', reason=reason)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
