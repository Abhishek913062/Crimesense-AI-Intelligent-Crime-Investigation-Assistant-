"""Evidence upload, processing pipeline, integrity check and chain of custody.
Files are saved on disk, details in MongoDB."""
import uuid
from datetime import date, datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from fastapi.responses import FileResponse
from pymongo import ReturnDocument

from app.config import settings
from app.db import mongo
from app.deps import change_reason, get_current_user, parse_object_id
from app.models.evidence import CustodyCreate, EvidenceOut, EvidenceType, EvidenceUpdate, evidence_out
from app.services import audit, pipeline
from app.services.case_context import get_case_or_404
from app.services.pipeline import metadata

router = APIRouter(tags=["evidence"], dependencies=[Depends(get_current_user)])


def _file_path(doc: dict) -> Path:
    return settings.upload_dir / doc["case_id"] / doc["stored_name"]


async def _get_evidence(evidence_id: str) -> dict:
    doc = await mongo.evidence.find_one({"_id": parse_object_id(evidence_id)})
    if doc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Evidence not found")
    return doc


async def _counts(match: dict) -> dict[str, dict[str, int]]:
    """{evidence_id: {"pending": 2, "confirmed": 1}} for the evidence cards."""
    pipeline_ = [{"$match": match}, {"$group": {"_id": {"e": "$evidence_id", "s": "$status"}, "n": {"$sum": 1}}}]
    out: dict[str, dict[str, int]] = {}
    async for row in await mongo.detections.aggregate(pipeline_):
        out.setdefault(row["_id"]["e"], {})[row["_id"]["s"]] = row["n"]
    return out


async def _out(doc: dict) -> EvidenceOut:
    counts = await _counts({"evidence_id": str(doc["_id"])})
    return evidence_out(doc, counts.get(str(doc["_id"])))


def _custody(action: str, user: dict, holder: str = "", location: str = "", notes: str = "") -> dict:
    return {"at": datetime.now(timezone.utc), "action": action, "holder": holder or user["name"],
            "location": location, "notes": notes, "recorded_by": audit.actor(user)}


@router.post("/cases/{case_id}/evidence", response_model=EvidenceOut, status_code=status.HTTP_201_CREATED)
async def upload_evidence(
    case_id: str,
    file: UploadFile = File(...),
    title: str = Form(..., min_length=1, max_length=200),
    evidence_type: EvidenceType = Form("photo"),
    description: str = Form("", max_length=5000),
    collected_location: str = Form("", max_length=300),
    collected_at: date | None = Form(None),
    auto_process: bool = Form(True),  # start the AI pipeline straight away
    user: dict = Depends(get_current_user),
):
    case_id = str((await get_case_or_404(case_id))["_id"])

    data = await file.read()
    if len(data) == 0:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The file is empty")
    if len(data) > settings.max_upload_mb * 1024 * 1024:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, f"File is larger than {settings.max_upload_mb} MB")

    # Save with a random name (avoids clashes and unsafe file names)
    stored_name = uuid.uuid4().hex + Path(file.filename or "").suffix.lower()
    folder = settings.upload_dir / case_id
    folder.mkdir(parents=True, exist_ok=True)
    (folder / stored_name).write_bytes(data)
    content_type = file.content_type or "application/octet-stream"

    doc = {
        "case_id": case_id,
        "title": title.strip(),
        "evidence_type": evidence_type,
        "description": description,
        "collected_location": collected_location,
        "collected_at": collected_at.isoformat() if collected_at else None,
        "filename": file.filename or stored_name,
        "stored_name": stored_name,
        "content_type": content_type,
        "size": len(data),
        "sha256": metadata.sha256(data),
        "metadata": metadata.extract(data, content_type),
        "custody": [_custody("collected", user, location=collected_location, notes="Uploaded to CrimeSense")],
        "review_status": "unreviewed",
        "processing": {"status": "not_started"},
        "visible_text": [],
        "uploaded_by": {"id": str(user["_id"]), "name": user["name"]},
        "created_at": datetime.now(timezone.utc),
        "analysis": None,
        "analyzed_at": None,
    }
    result = await mongo.evidence.insert_one(doc)
    doc["_id"] = result.inserted_id
    await audit.record(user, "evidence.upload", case_id, "evidence", str(doc["_id"]),
                       f'Uploaded "{doc["title"]}" ({doc["filename"]}, SHA-256 {doc["sha256"][:12]}…)')
    await pipeline.metadata_event(doc, user)
    if auto_process and pipeline.vision.accepts(content_type):
        await pipeline.start(doc, user)
        doc = await mongo.evidence.find_one({"_id": doc["_id"]})
    return await _out(doc)


@router.get("/cases/{case_id}/evidence", response_model=list[EvidenceOut])
async def list_evidence(case_id: str):
    counts = await _counts({"case_id": case_id})
    cursor = mongo.evidence.find({"case_id": case_id}).sort("created_at", -1)
    return [evidence_out(d, counts.get(str(d["_id"]))) async for d in cursor]


@router.get("/evidence/{evidence_id}", response_model=EvidenceOut)
async def get_evidence(evidence_id: str):
    return await _out(await _get_evidence(evidence_id))


@router.get("/evidence/{evidence_id}/file")
async def download_file(evidence_id: str):
    doc = await _get_evidence(evidence_id)
    path = _file_path(doc)
    if not path.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File is missing on the server")
    # inline = browser shows images/PDFs instead of forcing a download
    return FileResponse(path, media_type=doc["content_type"], filename=doc["filename"], content_disposition_type="inline")


@router.put("/evidence/{evidence_id}", response_model=EvidenceOut)
async def update_evidence(evidence_id: str, body: EvidenceUpdate,
                          user: dict = Depends(get_current_user), reason: str = Depends(change_reason)):
    changes = {
        k: v for k, v in body.model_dump(mode="json", exclude_unset=True).items()
        if v is not None or k == "collected_at"
    }
    if not changes:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No fields to update")
    before = await _get_evidence(evidence_id)
    doc = await mongo.evidence.find_one_and_update(
        {"_id": before["_id"]}, {"$set": changes}, return_document=ReturnDocument.AFTER
    )
    summary = (f'Marked "{doc["title"]}" as {doc["review_status"]}' if list(changes) == ["review_status"]
               else f'Edited evidence "{doc["title"]}"')
    await audit.record(user, "evidence.update", doc["case_id"], "evidence", evidence_id, summary,
                       changes=audit.diff(before, doc, list(changes)), reason=reason)
    return await _out(doc)


@router.delete("/evidence/{evidence_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_evidence(evidence_id: str, user: dict = Depends(get_current_user), reason: str = Depends(change_reason)):
    doc = await _get_evidence(evidence_id)
    if doc["uploaded_by"]["id"] != str(user["_id"]):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the officer who uploaded this evidence can delete it")
    _file_path(doc).unlink(missing_ok=True)
    await mongo.evidence.delete_one({"_id": doc["_id"]})
    await mongo.detections.delete_many({"evidence_id": evidence_id})
    await mongo.events.update_many({"evidence_ids": evidence_id}, {"$pull": {"evidence_ids": evidence_id}})
    await audit.record(user, "evidence.delete", doc["case_id"], "evidence", evidence_id,
                       f'Deleted evidence "{doc["title"]}" (SHA-256 {doc.get("sha256", "?")[:12]}…)', reason=reason)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/evidence/{evidence_id}/process", response_model=EvidenceOut)
async def process_evidence(evidence_id: str, user: dict = Depends(get_current_user)):
    """Start (or re-run) the AI pipeline in the background. Poll GET /evidence/{id} for the result.
    Re-running keeps detections an officer already reviewed."""
    doc = await _get_evidence(evidence_id)
    if not _file_path(doc).exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "File is missing on the server")
    if not pipeline.vision.accepts(doc["content_type"]):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "AI can only process images, video, audio, PDFs or text files")
    if (doc.get("processing") or {}).get("status") == "processing":
        raise HTTPException(status.HTTP_409_CONFLICT, "This evidence is already being processed")
    await pipeline.start(doc, user)
    return await _out(await _get_evidence(evidence_id))


@router.get("/evidence/{evidence_id}/verify")
async def verify_integrity(evidence_id: str, user: dict = Depends(get_current_user)):
    """Re-compute the file's SHA-256 and compare it with the one saved at upload."""
    doc = await _get_evidence(evidence_id)
    path = _file_path(doc)
    current = metadata.sha256(path.read_bytes()) if path.exists() else None
    ok = current is not None and current == doc.get("sha256")
    await audit.record(user, "evidence.verify", doc["case_id"], "evidence", evidence_id,
                       f'Integrity check of "{doc["title"]}": {"OK" if ok else "MISMATCH"}')
    return {"ok": ok, "stored": doc.get("sha256"), "current": current}


@router.post("/evidence/{evidence_id}/custody", response_model=EvidenceOut)
async def add_custody(evidence_id: str, body: CustodyCreate, user: dict = Depends(get_current_user)):
    doc = await _get_evidence(evidence_id)
    entry = _custody(body.action, user, body.holder, body.location, body.notes)
    doc = await mongo.evidence.find_one_and_update(
        {"_id": doc["_id"]}, {"$push": {"custody": entry}}, return_document=ReturnDocument.AFTER
    )
    await audit.record(user, "evidence.custody", doc["case_id"], "evidence", evidence_id,
                       f'Custody: "{doc["title"]}" {body.action} - {body.holder}', meta=audit.json_safe(entry))
    return await _out(doc)
