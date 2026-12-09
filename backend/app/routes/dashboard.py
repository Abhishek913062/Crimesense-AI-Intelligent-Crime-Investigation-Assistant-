"""Numbers and chart data for the dashboard."""
from datetime import datetime, timezone

from bson import ObjectId
from fastapi import APIRouter, Depends

from app.db import mongo
from app.deps import get_current_user
from app.models.case import case_out

router = APIRouter(prefix="/dashboard", tags=["dashboard"], dependencies=[Depends(get_current_user)])


async def _count_by(collection, field: str, match: dict | None = None) -> dict[str, int]:
    """e.g. {"open": 3, "closed": 1} - uses a MongoDB aggregation ($group)."""
    pipeline = [{"$match": match or {}}, {"$group": {"_id": f"${field}", "count": {"$sum": 1}}}]
    cursor = await collection.aggregate(pipeline)
    return {doc["_id"]: doc["count"] async for doc in cursor}


async def _cases_per_month(months: int = 12) -> list[dict]:
    """New cases per month for the last `months` months (months with 0 included)."""
    now = datetime.now(timezone.utc)
    # First day of the month `months - 1` months ago (so the current month is the last bar)
    first = now.year * 12 + now.month - 1 - (months - 1)
    start = now.replace(year=first // 12, month=first % 12 + 1, day=1, hour=0, minute=0, second=0, microsecond=0)
    pipeline = [
        {"$match": {"created_at": {"$gte": start}}},
        {"$group": {"_id": {"$dateToString": {"format": "%Y-%m", "date": "$created_at"}}, "count": {"$sum": 1}}},
    ]
    counts = {d["_id"]: d["count"] async for d in await mongo.cases.aggregate(pipeline)}

    result, y, m = [], start.year, start.month
    for _ in range(months):
        key = f"{y}-{m:02d}"
        result.append({"month": key, "count": counts.get(key, 0)})
        y, m = (y + 1, 1) if m == 12 else (y, m + 1)
    return result


async def _needs_attention(limit: int = 6) -> list[dict]:
    """Cases with the most work waiting: pending detections, open high-priority leads, suggested events."""
    work: dict[str, dict] = {}
    for coll, match, key in ((mongo.detections, {"status": "pending"}, "pending_reviews"),
                             (mongo.leads, {"status": {"$in": ["open", "in_progress"]}, "priority": "high"}, "high_leads"),
                             (mongo.events, {"status": "suggested"}, "suggested_events")):
        for case_id, n in (await _count_by(coll, "case_id", match)).items():
            work.setdefault(case_id, {"pending_reviews": 0, "high_leads": 0, "suggested_events": 0})[key] = n
    ranked = sorted(work.items(), key=lambda kv: -(kv[1]["pending_reviews"] + 3 * kv[1]["high_leads"] + kv[1]["suggested_events"]))
    out = []
    for case_id, counts in ranked[:limit]:
        if not ObjectId.is_valid(case_id):
            continue
        c = await mongo.cases.find_one({"_id": ObjectId(case_id)}, {"case_number": 1, "title": 1, "priority": 1})
        if c:
            out.append({"id": case_id, "case_number": c["case_number"], "title": c["title"], "priority": c["priority"], **counts})
    return out


@router.get("/stats")
async def stats():
    by_status = await _count_by(mongo.cases, "status")
    # Suspects = person entities marked suspect / person of interest (falls back to suspect statements)
    poi_query = {"status": "active", "type": "person", "$or": [{"role": "suspect"}, {"person_of_interest": True}]}
    suspects = await mongo.entities.count_documents(poi_query) or len(
        await mongo.statements.distinct("person_name", {"role": "suspect"}))
    recent = mongo.cases.find().sort("created_at", -1).limit(5)
    return {
        "totals": {
            "cases": sum(by_status.values()),
            "active_cases": by_status.get("open", 0) + by_status.get("under_investigation", 0),
            "evidence": await mongo.evidence.count_documents({}),
            "evidence_analyzed": await mongo.evidence.count_documents({"analysis": {"$ne": None}}),
            "statements": await mongo.statements.count_documents({}),
            "suspects": suspects,
            "pending_reviews": await mongo.detections.count_documents({"status": "pending"}),
            "entities": await mongo.entities.count_documents({"status": "active"}),
            "open_leads": await mongo.leads.count_documents({"status": {"$in": ["open", "in_progress"]}}),
            "high_leads": await mongo.leads.count_documents({"status": {"$in": ["open", "in_progress"]}, "priority": "high"}),
        },
        "detections_by_status": await _count_by(mongo.detections, "status"),
        "entities_by_type": await _count_by(mongo.entities, "type", {"status": "active"}),
        "needs_attention": await _needs_attention(),
        "by_status": by_status,
        "by_priority": await _count_by(mongo.cases, "priority"),
        "by_crime_type": await _count_by(mongo.cases, "crime_type"),
        "statements_by_role": await _count_by(mongo.statements, "role"),
        "cases_per_month": await _cases_per_month(),
        "recent_cases": [case_out(d).model_dump(mode="json") async for d in recent],
    }
