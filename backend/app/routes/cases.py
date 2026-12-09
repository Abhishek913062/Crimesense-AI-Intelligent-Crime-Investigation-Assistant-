"""Case management (create, list, view, edit, delete). All routes need a login."""
import re
import shutil
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pymongo import ReturnDocument

from app.config import settings
from app.db import mongo
from app.deps import change_reason, get_current_user, parse_object_id
from app.models.case import CaseCreate, CaseOut, CaseStatus, CaseUpdate, CrimeType, Priority, case_out
from app.services import audit, graph

# Every route in this router requires a logged-in user
router = APIRouter(prefix="/cases", tags=["cases"], dependencies=[Depends(get_current_user)])


async def _new_case_number() -> str:
    """Generate the next case number, e.g. CS-2026-0001 (restarts each year)."""
    year = datetime.now(timezone.utc).year
    seq = await mongo.next_sequence(f"case_number_{year}")
    return f"CS-{year}-{seq:04d}"


@router.post("", response_model=CaseOut, status_code=status.HTTP_201_CREATED)
async def create_case(body: CaseCreate, user: dict = Depends(get_current_user)):
    now = datetime.now(timezone.utc)
    # mode="json" turns the date into a "YYYY-MM-DD" string MongoDB can store
    doc = body.model_dump(mode="json")
    doc.update(
        case_number=await _new_case_number(),
        created_by={"id": str(user["_id"]), "name": user["name"]},
        created_at=now,
        updated_at=now,
    )
    result = await mongo.cases.insert_one(doc)
    doc["_id"] = result.inserted_id
    await audit.record(user, "case.create", str(doc["_id"]), "case", str(doc["_id"]),
                       f'Opened case {doc["case_number"]}: {doc["title"]}')
    return case_out(doc)


@router.get("", response_model=list[CaseOut])
async def list_cases(
    q: str | None = Query(None, description="Search title, case number or location"),
    status_: CaseStatus | None = Query(None, alias="status"),
    priority: Priority | None = None,
    crime_type: CrimeType | None = None,
    limit: int = Query(100, ge=1, le=500),
):
    # Build the MongoDB filter from whichever options were given
    query: dict = {}
    if status_:
        query["status"] = status_
    if priority:
        query["priority"] = priority
    if crime_type:
        query["crime_type"] = crime_type
    if q:
        pattern = {"$regex": re.escape(q.strip()), "$options": "i"}  # case-insensitive "contains"
        query["$or"] = [{"title": pattern}, {"case_number": pattern}, {"location": pattern}]

    cursor = mongo.cases.find(query).sort("created_at", -1).limit(limit)
    return [case_out(doc) async for doc in cursor]


@router.get("/{case_id}", response_model=CaseOut)
async def get_case(case_id: str):
    doc = await mongo.cases.find_one({"_id": parse_object_id(case_id)})
    if doc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Case not found")
    return case_out(doc)


@router.put("/{case_id}", response_model=CaseOut)
async def update_case(case_id: str, body: CaseUpdate,
                      user: dict = Depends(get_current_user), reason: str = Depends(change_reason)):
    # Only fields that were sent. None is allowed only for incident_date (to clear it).
    changes = {
        k: v for k, v in body.model_dump(mode="json", exclude_unset=True).items()
        if v is not None or k == "incident_date"
    }
    if not changes:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No fields to update")
    changes["updated_at"] = datetime.now(timezone.utc)

    before = await mongo.cases.find_one({"_id": parse_object_id(case_id)})
    if before is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Case not found")
    doc = await mongo.cases.find_one_and_update(
        {"_id": before["_id"]},
        {"$set": changes},
        return_document=ReturnDocument.AFTER,
    )
    await audit.record(user, "case.update", case_id, "case", case_id, f'Edited case {doc["case_number"]}',
                       changes=audit.diff(before, doc, list(body.model_fields_set)), reason=reason)
    return case_out(doc)


@router.delete("/{case_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_case(case_id: str, user: dict = Depends(get_current_user), reason: str = Depends(change_reason)):
    oid = parse_object_id(case_id)
    doc = await mongo.cases.find_one({"_id": oid}, {"created_by": 1, "case_number": 1, "title": 1})
    if doc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Case not found")
    # Only the officer who created the case may delete it
    if doc["created_by"]["id"] != str(user["_id"]):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the officer who created this case can delete it")
    await mongo.cases.delete_one({"_id": oid})

    # Also remove everything that belonged to the case (except the audit trail, which is kept forever)
    case_id = str(oid)
    for collection in (mongo.evidence, mongo.statements, mongo.analyses, mongo.detections,
                       mongo.entities, mongo.relationships, mongo.events, mongo.leads):
        await collection.delete_many({"case_id": case_id})
    await mongo.counters.delete_many({"_id": {"$regex": f"^det:{case_id}:"}})
    await audit.record(user, "case.delete", case_id, "case", case_id,
                       f'Deleted case {doc["case_number"]}: {doc["title"]}', reason=reason)
    shutil.rmtree(settings.upload_dir / case_id, ignore_errors=True)
    try:
        await graph.delete_case_graph(case_id)
    except Exception:
        pass  # Neo4j down: the case is still deleted, leftover nodes are harmless
    return Response(status_code=status.HTTP_204_NO_CONTENT)
