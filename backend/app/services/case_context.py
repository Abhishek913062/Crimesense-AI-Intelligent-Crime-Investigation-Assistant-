"""Helpers shared by the AI features: load a case, describe it as text, save AI results.

The text given to the AI labels every source with a short REF:
    E1, E2...  evidence items          S1...  statements
    D1...      detections in evidence  N1...  entities (people, vehicles, places...)
    T1...      timeline events
The AI must cite these refs; services/grounding.py turns them back into real ids.
"""
from dataclasses import dataclass, field
from datetime import datetime, timezone

from fastapi import HTTPException, status
from pydantic import BaseModel

from app.db import mongo
from app.deps import parse_object_id
from app.models.ai import AnalysisOut
from app.services import audit, llm


async def get_case_or_404(case_id: str) -> dict:
    doc = await mongo.cases.find_one({"_id": parse_object_id(case_id)})
    if doc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Case not found")
    return doc


@dataclass
class CaseData:
    case: dict
    evidence: list[dict]
    statements: list[dict]
    entities: list[dict] = field(default_factory=list)       # active only
    detections: list[dict] = field(default_factory=list)     # not rejected
    events: list[dict] = field(default_factory=list)         # not rejected, in time order
    relationships: list[dict] = field(default_factory=list)  # not rejected
    leads: list[dict] = field(default_factory=list)

    def has_material(self) -> bool:
        return bool(self.evidence or self.statements or self.events)


async def load_case_data(case_id: str) -> CaseData:
    """Everything we know about a case, in one object."""
    case = await get_case_or_404(case_id)
    cid = str(case["_id"])
    by_time = [("created_at", 1)]
    return CaseData(
        case=case,
        evidence=await mongo.evidence.find({"case_id": cid}).sort(by_time).to_list(),
        statements=await mongo.statements.find({"case_id": cid}).sort(by_time).to_list(),
        entities=await mongo.entities.find({"case_id": cid, "status": "active"}).sort(by_time).to_list(),
        detections=await mongo.detections.find({"case_id": cid, "status": {"$ne": "rejected"}}).sort(by_time).to_list(),
        events=await mongo.events.find({"case_id": cid, "status": {"$ne": "rejected"}})
        .sort([("occurred_at", 1), ("created_at", 1)]).to_list(),
        relationships=await mongo.relationships.find({"case_id": cid, "status": {"$ne": "rejected"}}).to_list(),
        leads=await mongo.leads.find({"case_id": cid, "status": {"$in": ["open", "in_progress"]}}).to_list(),
    )


def _bullets(items: list[str]) -> str:
    return "".join(f"\n    - {i}" for i in items)


def case_header(case: dict) -> str:
    return "\n".join([
        "=== CASE ===",
        f"Case number: {case['case_number']}",
        f"Title: {case['title']}",
        f"Crime type: {case['crime_type']}",
        f"Location: {case.get('location') or 'unknown'}",
        f"Incident date: {case.get('incident_date') or 'unknown'}",
        f"Status: {case['status']}, priority: {case['priority']}",
        f"Description: {case.get('description') or 'none'}",
    ])


def build_context(data: CaseData) -> tuple[str, dict[str, dict]]:
    """Write the whole case as text with refs. Returns (text, refs) where
    refs = {"E1": {"ref": "E1", "kind": "evidence", "id": "...", "label": "CCTV still"}, ...}."""
    refs: dict[str, dict] = {}
    ids: dict[str, str] = {}  # mongo id -> ref, to point at other items

    def add(prefix: str, kind: str, doc: dict, label: str, **extra) -> str:
        ref = f"{prefix}{sum(1 for r in refs if r.startswith(prefix)) + 1}"
        refs[ref] = {"ref": ref, "kind": kind, "id": str(doc["_id"]), "label": label, **extra}
        ids[str(doc["_id"])] = ref
        return ref

    # Give every item its ref first, so sections can point at each other
    for e in data.entities:
        add("N", "entity", e, e["name"])
    for e in data.evidence:
        add("E", "evidence", e, e["title"])
    for d in data.detections:
        add("D", "detection", d, d["temp_id"], evidence_id=d["evidence_id"])
    for s in data.statements:
        add("S", "statement", s, f"{s['person_name']} ({s['role']})")
    for ev in data.events:
        add("T", "event", ev, ev["title"])

    names = {str(e["_id"]): e["name"] for e in data.entities}

    def who(entity_id: str | None) -> str:
        return f"{ids.get(entity_id, '?')} {names.get(entity_id, 'unknown')}" if entity_id else ""

    lines = [case_header(data.case), "", f"=== ENTITIES - verified register ({len(data.entities)}) ==="]
    for e in data.entities:
        bits = [e["type"], f"role={e['role']}" if e.get("role") else "",
                f"identity confidence={e.get('confidence')}", "PERSON OF INTEREST" if e.get("person_of_interest") else "",
                f"aliases={', '.join(e['aliases'])}" if e.get("aliases") else ""]
        lines.append(f"[{ids[str(e['_id'])]}] {e['name']} - " + ", ".join(b for b in bits if b))
        if e.get("description"):
            lines.append(f"  Description: {e['description']}")
        if e.get("notes"):
            lines.append(f"  Officer notes: {e['notes']}")

    lines += ["", f"=== RELATIONSHIPS ({len(data.relationships)}) ==="]
    for r in data.relationships:
        lines.append(f"{who(r['source_id'])} -{r['relation']}-> {who(r['target_id'])} "
                     f"({r['status']}, {r.get('confidence')}) {r.get('description', '')}")

    dets_by_evidence: dict[str, list[dict]] = {}
    for d in data.detections:
        dets_by_evidence.setdefault(d["evidence_id"], []).append(d)

    lines += ["", f"=== EVIDENCE ({len(data.evidence)} items) ==="]
    for e in data.evidence:
        lines.append(
            f"[{ids[str(e['_id'])]}] \"{e['title']}\" type={e['evidence_type']}, file={e['filename']}, "
            f"collected at={e.get('collected_location') or '?'} on {e.get('collected_at') or '?'}, "
            f"review={e.get('review_status', 'unreviewed')}"
        )
        meta = e.get("metadata") or {}
        if meta.get("taken_at") or meta.get("gps"):
            lines.append(f"  File metadata: taken_at={meta.get('taken_at') or '?'}, gps={meta.get('gps') or '?'}")
        if e.get("description"):
            lines.append(f"  Officer notes: {e['description']}")
        a = e.get("analysis")
        if a:
            lines.append(f"  AI analysis: {a['summary']}")
            lines.append(f"  Observations:{_bullets(a['observations'])}")
            lines.append(f"  Possible clues:{_bullets(a['possible_clues'])}")
        if e.get("visible_text"):
            lines.append(f"  Visible text: {'; '.join(e['visible_text'])}")
        for d in dets_by_evidence.get(str(e["_id"]), []):
            if d["status"] == "confirmed" and d.get("entity_id"):
                identity = f"IDENTIFIED BY OFFICER as {who(d['entity_id'])} ({d.get('link_confidence')})"
            else:
                identity = "not yet identified"
            attrs = ", ".join(f"{a['name']}={a['value']}" for a in d.get("attributes", []))
            when = f" seen at {', '.join(d['timestamps'])}" if d.get("timestamps") else ""
            lines.append(f"  [{ids[str(d['_id'])]}] {d['temp_id']} {d['kind']}: {d['label']} - {d['description']}"
                         f"{' (' + attrs + ')' if attrs else ''}{when}. {identity}")

    lines += ["", f"=== STATEMENTS ({len(data.statements)}) ==="]
    for s in data.statements:
        speaker = f", speaker entity {ids.get(s.get('entity_id'), '?')}" if s.get("entity_id") else ""
        lines.append(f"--- [{ids[str(s['_id'])]}] Statement - {s['person_name']} ({s['role']}) "
                     f"given on {s.get('statement_date') or '?'}{speaker} ---")
        lines.append(s["content"])

    lines += ["", f"=== TIMELINE EVENTS ({len(data.events)}) ==="]
    for ev in data.events:
        actors = ", ".join(who(a) for a in ev.get("actor_ids", [])) or ", ".join(ev.get("actor_names", [])) or "?"
        sources = [ids[x] for x in ev.get("evidence_ids", []) + ev.get("statement_ids", []) + ev.get("detection_ids", [])
                   if x in ids]
        lines.append(f"[{ids[str(ev['_id'])]}] {ev.get('occurred_at') or 'time unknown'} ({ev.get('precision')}) "
                     f"{ev['title']} | who: {actors} | where: {ev.get('location') or '?'} | "
                     f"status: {ev['status']}, source: {ev['source']} | supported by: {', '.join(sources) or 'none'}")

    if data.leads:
        lines += ["", f"=== OPEN LEADS ({len(data.leads)}) ==="]
        lines += [f"- [{l['priority']}] {l['title']} ({l['status']})" for l in data.leads]
    return "\n".join(lines), refs


async def save_analysis(case_id: str, kind: str, result: BaseModel | dict, user: dict, summary: str = "") -> AnalysisOut:
    """Store (or replace) the latest AI result of one kind for a case, and log it in the audit trail."""
    doc = {
        "case_id": case_id,
        "kind": kind,
        "result": result.model_dump(mode="json") if isinstance(result, BaseModel) else result,
        "created_at": datetime.now(timezone.utc),
        "created_by": user["name"],
        "ai": llm.ai_meta(),
    }
    await mongo.analyses.replace_one({"case_id": case_id, "kind": kind}, doc, upsert=True)
    await audit.record(user, f"ai.{kind}", case_id, "analysis", kind,
                       summary or f"Ran AI {kind.replace('_', ' ')}", meta=doc["ai"])
    return AnalysisOut(**doc)


async def get_analysis(case_id: str, kind: str) -> AnalysisOut | None:
    doc = await mongo.analyses.find_one({"case_id": case_id, "kind": kind})
    return AnalysisOut(**doc) if doc else None
