"""Evidence Processing Pipeline.

    upload ──> [metadata]  SHA-256 fingerprint + EXIF (time, camera, GPS)   (instant, at upload)
          └──> [vision AI] summary + detections (FACE_001, VEHICLE_001...) + timed events
                    │
                    ▼
          detections wait in the REVIEW QUEUE (status "pending") until an officer labels them
          events become "suggested" timeline events until an officer confirms them

Processing runs in the BACKGROUND (an asyncio task), so the officer can keep working;
the frontend polls the evidence until processing.status is "done" or "failed".

To add a new step later (face recognition, number-plate reader, speech-to-text, geocoding...),
write a function like `_run_vision` and add it to STEPS. Each step gets the same context dict.
"""
import asyncio
import logging
from datetime import datetime, timezone

from bson import ObjectId
from fastapi import HTTPException

from app.config import settings
from app.db import mongo
from app.models.event import TIME_PATTERN
from app.services import audit, llm
from app.services.pipeline import metadata, vision

log = logging.getLogger(__name__)

# Detection kind -> prefix of its temporary ID
PREFIX = {
    "face": "FACE", "person": "PERSON", "vehicle": "VEHICLE", "weapon": "WEAPON", "object": "OBJECT",
    "document": "DOC", "location": "LOC", "text": "TEXT", "other": "ITEM",
}

_running: set[asyncio.Task] = set()  # keep a reference so tasks aren't garbage-collected


async def next_temp_id(case_id: str, kind: str) -> str:
    """FACE_001, FACE_002... numbered per case and per kind."""
    prefix = PREFIX.get(kind, "ITEM")
    return f"{prefix}_{await mongo.next_sequence(f'det:{case_id}:{prefix}'):03d}"


def _valid_box(box: list[int]) -> list[int]:
    if len(box) != 4:
        return []
    ymin, xmin, ymax, xmax = (max(0, min(1000, int(v))) for v in box)
    return [ymin, xmin, ymax, xmax] if ymin < ymax and xmin < xmax else []


def clean_sort_key(value: str) -> str:
    value = (value or "").strip()[:19]
    return value if value and TIME_PATTERN.match(value) else ""


async def metadata_event(evidence: dict, user: dict | None) -> None:
    """If the photo says when it was taken, suggest a timeline event for it."""
    taken = (evidence.get("metadata") or {}).get("taken_at")
    if not taken:
        return
    now = datetime.now(timezone.utc)
    await mongo.events.insert_one({
        "case_id": evidence["case_id"], "occurred_at": taken[:16], "time_text": taken, "precision": "exact",
        "title": f'Photo "{evidence["title"]}" taken', "description": "From the camera's EXIF data (the camera clock may be wrong).",
        "actor_ids": [], "actor_names": [], "location": evidence.get("collected_location", ""), "location_entity_id": None,
        "evidence_ids": [str(evidence["_id"])], "statement_ids": [], "detection_ids": [],
        "confidence": "medium", "notes": "", "source": "metadata", "status": "suggested", "citations": [],
        "created_by": audit.actor(user), "created_at": now, "updated_at": now,
    })


# ---------- Steps ----------
async def _run_vision(ctx: dict) -> None:
    evidence, case = ctx["evidence"], ctx["case"]
    if not vision.accepts(evidence["content_type"]):
        return
    result = await vision.analyse(evidence, case, ctx["data"])
    evidence_id, case_id = str(evidence["_id"]), evidence["case_id"]
    now = datetime.now(timezone.utc)

    # Re-processing: replace only what nobody has reviewed yet
    await mongo.detections.delete_many({"evidence_id": evidence_id, "status": "pending"})
    await mongo.events.delete_many({"evidence_ids": evidence_id, "source": "ai_evidence", "status": "suggested"})

    label_to_id: dict[str, str] = {}
    for item in result.detections[:30]:
        doc = {
            "case_id": case_id, "evidence_id": evidence_id,
            "temp_id": await next_temp_id(case_id, item.kind),
            "kind": item.kind, "label": item.label.strip()[:150], "description": item.description,
            "attributes": [a.model_dump() for a in item.attributes],
            "box": _valid_box(item.box_2d), "timestamps": item.timestamps[:20],
            "ai_confidence": item.confidence, "status": "pending", "entity_id": None,
            "link_confidence": None, "notes": "", "corrected": False, "original": None,
            "reviewed_by": None, "reviewed_at": None, "created_at": now, "ai": ctx["ai"],
        }
        doc["_id"] = (await mongo.detections.insert_one(doc)).inserted_id
        label_to_id[doc["label"].lower()] = str(doc["_id"])
        ctx["detections"] += 1

    for ev in result.events[:40]:
        sort_key = clean_sort_key(ev.sort_key)
        await mongo.events.insert_one({
            "case_id": case_id, "occurred_at": sort_key, "time_text": ev.time_text,
            "precision": "exact" if "T" in sort_key else ("date_only" if sort_key else "unknown"),
            "title": ev.action[:300], "description": "", "actor_ids": [],
            "actor_names": ev.actors, "location": ev.location, "location_entity_id": None,
            "evidence_ids": [evidence_id], "statement_ids": [],
            "detection_ids": [label_to_id[a.lower()] for a in ev.actors if a.lower() in label_to_id],
            "confidence": ev.confidence, "notes": "", "source": "ai_evidence", "status": "suggested",
            "citations": [], "created_by": audit.actor(None), "created_at": now, "updated_at": now,
        })
        ctx["events"] += 1

    analysis = result.model_dump(mode="json", exclude={"detections", "events", "visible_text"})
    await mongo.evidence.update_one({"_id": evidence["_id"]}, {"$set": {
        "analysis": analysis, "analyzed_at": now, "visible_text": result.visible_text[:50], "ai": ctx["ai"],
    }})


STEPS = [_run_vision]
# Future steps (see docs/ARCHITECTURE.md): face_embeddings, plate_reader, speech_to_text, geocode


async def process(evidence_id, user: dict) -> None:
    """Run every step for one evidence item. Never raises: errors are saved on the evidence."""
    evidence = await mongo.evidence.find_one({"_id": evidence_id})
    started = datetime.now(timezone.utc)
    ctx = {"evidence": evidence, "detections": 0, "events": 0, "ai": llm.ai_meta()}
    try:
        ctx["case"] = await mongo.cases.find_one({"_id": ObjectId(evidence["case_id"])})
        ctx["data"] = (settings.upload_dir / evidence["case_id"] / evidence["stored_name"]).read_bytes()
        for step in STEPS:
            await step(ctx)
        state = {"status": "done", "error": ""}
    except HTTPException as e:
        state = {"status": "failed", "error": str(e.detail)}
    except Exception as e:
        log.exception("Evidence processing failed")
        state = {"status": "failed", "error": str(e) or type(e).__name__}

    state.update(started_at=started, finished_at=datetime.now(timezone.utc),
                 detections=ctx["detections"], events=ctx["events"])
    review = "in_review" if ctx["detections"] else evidence.get("review_status", "unreviewed")
    await mongo.evidence.update_one({"_id": evidence["_id"]}, {"$set": {"processing": state, "review_status": review}})
    await audit.record(
        user, "ai.evidence_pipeline", evidence["case_id"], "evidence", str(evidence["_id"]),
        f'Processed "{evidence["title"]}": {ctx["detections"]} detections, {ctx["events"]} events'
        if state["status"] == "done" else f'Processing "{evidence["title"]}" failed: {state["error"][:200]}',
        meta=ctx["ai"],
    )


async def start(evidence: dict, user: dict) -> None:
    """Mark the evidence as processing and run the pipeline in the background."""
    await mongo.evidence.update_one({"_id": evidence["_id"]}, {"$set": {"processing": {
        "status": "processing", "error": "", "started_at": datetime.now(timezone.utc),
        "finished_at": None, "detections": 0, "events": 0,
    }}})
    task = asyncio.create_task(process(evidence["_id"], user))
    _running.add(task)
    task.add_done_callback(_running.discard)


async def reset_stuck() -> None:
    """On server start: anything still 'processing' was interrupted by a restart."""
    try:
        await mongo.evidence.update_many(
            {"processing.status": "processing"},
            {"$set": {"processing.status": "failed", "processing.error": "Interrupted by a server restart. Run it again."}},
        )
    except Exception:
        pass
