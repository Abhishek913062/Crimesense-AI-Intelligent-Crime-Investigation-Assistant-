"""Case intelligence layer: AI profiles + summaries (all cited), multi-evidence correlation,
and the case command-centre overview (counts, progress, persons of interest, open leads)."""
from fastapi import APIRouter, Depends, HTTPException, status

from app.db import mongo
from app.deps import get_current_user
from app.models.ai import AnalysisOut, CaseIntelligence, CorrelationReport
from app.models.entity import entity_out
from app.models.event import event_out
from app.models.lead import lead_out
from app.services import audit, correlation, entities, llm
from app.services.case_context import build_context, get_analysis, get_case_or_404, load_case_data, save_analysis
from app.services.grounding import ground

router = APIRouter(prefix="/cases/{case_id}", tags=["intelligence"], dependencies=[Depends(get_current_user)])

GROUNDING_RULES = """RULES:
- Every claim must cite the refs (E/S/D/N/T) it is based on. A claim you cannot cite, do not make.
- Officers' identifications (detections "IDENTIFIED BY OFFICER") are facts; unidentified detections are not.
- Never decide who an unidentified person is; you may say a detection "may match" someone, as a suggestion.
- Separate facts from inference: words like "may", "possibly" for anything not directly in the sources."""


@router.post("/intelligence", response_model=AnalysisOut)
async def build_intelligence(case_id: str, user: dict = Depends(get_current_user)):
    data = await load_case_data(case_id)
    if not data.has_material():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Add some evidence, statements or timeline events first")
    text, refs = build_context(data)
    prompt = f"""{text}

Build the INTELLIGENCE PICTURE of this case:
- overview: where the case stands
- profiles: one per PERSON entity (suspects / persons of interest first) with key facts,
  movements (where and when), connections and open questions
- evidence_summaries: one per evidence item, with its significance
- event_summaries: the key events in order
- relationship_summaries: the important connections
- insights: patterns, inconsistencies, connections, gaps, risks and leads worth following
- information_gaps

{GROUNDING_RULES}"""
    report = await llm.generate_json(prompt, CaseIntelligence)
    result, dropped = ground(report.model_dump(mode="json"), refs)
    result["dropped_citations"] = dropped
    return await save_analysis(case_id, "intelligence", result, user,
                               f"AI intelligence: {len(report.profiles)} profiles, {len(report.insights)} insights")


@router.get("/intelligence", response_model=AnalysisOut | None)
async def get_intelligence(case_id: str):
    return await get_analysis(case_id, "intelligence")


@router.get("/correlations/rules")
async def rule_correlations(case_id: str):
    """Instant, rule-based correlations on the verified data (no AI, always up to date)."""
    return correlation.correlate(await load_case_data(case_id))


@router.post("/correlations", response_model=AnalysisOut)
async def ai_correlations(case_id: str, user: dict = Depends(get_current_user)):
    """AI looks for connections the rules can't see (e.g. an unlabelled face that fits a witness description)."""
    data = await load_case_data(case_id)
    if not data.has_material():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Add some evidence, statements or timeline events first")
    text, refs = build_context(data)
    rules = correlation.correlate(data)
    known = "\n".join(f"- {r['title']}" for r in rules) or "none"
    prompt = f"""{text}

CONNECTIONS ALREADY FOUND BY RULES (do not repeat these):
{known}

Cross-reference ALL sources (images, videos, statements, notes, timeline, entities) and list
other possible connections, for example:
- an unidentified detection (D-ref) that fits the description of a person/vehicle in a statement
- the same vehicle, object or clothing appearing in different evidence items
- a person placed at two locations at overlapping times
- timings that line up (or conflict) across sources
Each suggestion needs a concrete next step for the officer.

{GROUNDING_RULES}"""
    report = await llm.generate_json(prompt, CorrelationReport)
    result, dropped = ground(report.model_dump(mode="json"), refs)
    result["dropped_citations"] = dropped
    return await save_analysis(case_id, "correlations", result, user,
                               f"AI correlation: {len(report.suggestions)} suggestions")


@router.get("/correlations", response_model=AnalysisOut | None)
async def get_ai_correlations(case_id: str):
    return await get_analysis(case_id, "correlations")


# ---------- Command centre ----------
def _ratio(done: int, total: int) -> float | None:
    return round(done / total, 3) if total else None


@router.get("/overview")
async def overview(case_id: str):
    case = await get_case_or_404(case_id)
    cid = str(case["_id"])
    evidence = await mongo.evidence.find({"case_id": cid}, {"processing": 1, "review_status": 1}).to_list()
    det = {s: await mongo.detections.count_documents({"case_id": cid, "status": s}) for s in ("pending", "confirmed", "rejected")}
    statements = await mongo.statements.find({"case_id": cid}, {"analysis": 1}).to_list()
    events = await mongo.events.find({"case_id": cid, "status": {"$ne": "rejected"}}).to_list()
    leads = await mongo.leads.find({"case_id": cid}).to_list()
    ents = await mongo.entities.find({"case_id": cid, "status": "active"}).to_list()
    active_leads = [l for l in leads if l["status"] != "dismissed"]

    processed = sum(1 for e in evidence if (e.get("processing") or {}).get("status") == "done")
    verified = sum(1 for e in evidence if e.get("review_status") == "verified")
    confirmed_events = sum(1 for e in events if e["status"] == "confirmed")
    progress = {
        "Evidence processed": _ratio(processed, len(evidence)),
        "Detections reviewed": _ratio(det["confirmed"] + det["rejected"], sum(det.values())),
        "Evidence verified": _ratio(verified, len(evidence)),
        "Statements analysed": _ratio(sum(1 for s in statements if s.get("analysis")), len(statements)),
        "Timeline confirmed": _ratio(confirmed_events, len(events)),
        "Leads completed": _ratio(sum(1 for l in active_leads if l["status"] == "done"), len(active_leads)),
    }
    parts = [v for v in progress.values() if v is not None]

    by_type: dict[str, int] = {}
    for e in ents:
        by_type[e["type"]] = by_type.get(e["type"], 0) + 1
    poi_docs = [e for e in ents if e.get("person_of_interest") or e.get("role") == "suspect"]
    pics = await entities.avatars(poi_docs)
    poi = [entity_out(e, pics.get(e.get("avatar_detection_id") or "")) for e in poi_docs]

    intel = await get_analysis(cid, "intelligence")
    insights = (intel.result.get("insights", [])[:4] if intel else [])
    recent = await mongo.audit_log.find({"case_id": cid}).sort("seq", -1).limit(8).to_list()
    timeline = sorted((e for e in events if e["status"] == "confirmed" and e.get("occurred_at")),
                      key=lambda e: e["occurred_at"])

    return {
        "counts": {
            "evidence": len(evidence), "evidence_processed": processed, "evidence_verified": verified,
            "evidence_processing": sum(1 for e in evidence if (e.get("processing") or {}).get("status") == "processing"),
            "detections": det, "statements": len(statements), "entities": len(ents), "entities_by_type": by_type,
            "relationships": await mongo.relationships.count_documents({"case_id": cid, "status": {"$ne": "rejected"}}),
            "relationships_suggested": await mongo.relationships.count_documents({"case_id": cid, "status": "suggested"}),
            "events": len(events), "events_confirmed": confirmed_events,
            "events_suggested": sum(1 for e in events if e["status"] == "suggested"),
            "leads_open": sum(1 for l in leads if l["status"] in ("open", "in_progress")),
            "leads_done": sum(1 for l in leads if l["status"] == "done"),
        },
        "progress": {"overall": round(sum(parts) / len(parts), 3) if parts else 0, "parts": progress},
        "persons_of_interest": poi,
        "open_leads": [lead_out(l) for l in sorted(
            (l for l in leads if l["status"] in ("open", "in_progress")),
            key=lambda l: ({"high": 0, "medium": 1, "low": 2}[l["priority"]], l["created_at"]))][:6],
        "timeline_preview": [event_out(e) for e in timeline[-6:]],
        "insights": insights,
        "insights_at": intel.created_at if intel else None,
        "correlations": correlation.correlate(await load_case_data(cid))[:5],
        "recent_activity": [audit.entry_out(a) for a in recent],
    }
