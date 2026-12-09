"""Multi-evidence correlation: find connections ACROSS photos, videos, statements and the timeline.

Two layers:
1. RULES (this file) - exact, explainable checks on verified data. Free, instant, repeatable:
   - the same entity identified in several evidence items
   - a person seen in evidence AND named in someone's statement
   - two entities seen together in the same evidence item
   - the same entity at several locations in the timeline
   - the same number plate (or other ID text) in different evidence items
   - entities that are probably duplicates ("Ravi" and "Ravi Kumar")
2. AI (routes/intelligence.py) - fuzzy matches the rules can't see, e.g. an UNLABELLED face
   that fits a witness's description. Always returned as suggestions for the officer.
"""
import itertools
import re

from app.services.case_context import CaseData
from app.services.entities import all_names, mentions, normalize

ID_ATTRIBUTES = ("plate", "registration", "phone", "serial", "imei", "licence", "license")


def _cite(kind: str, doc: dict, label: str, **extra) -> dict:
    return {"kind": kind, "id": str(doc["_id"]), "label": label, **extra}


def correlate(data: CaseData) -> list[dict]:
    evidence = {str(e["_id"]): e for e in data.evidence}
    entities = {str(e["_id"]): e for e in data.entities}
    results: list[dict] = []

    def add(kind, title, strength, citations, entity_ids=()):
        results.append({"kind": kind, "title": title, "strength": strength,
                        "entity_ids": list(entity_ids), "citations": citations})

    # Evidence each entity was identified in (confirmed detections only)
    seen_in: dict[str, dict[str, list[dict]]] = {}
    for d in data.detections:
        if d["status"] == "confirmed" and d.get("entity_id") in entities and d["evidence_id"] in evidence:
            seen_in.setdefault(d["entity_id"], {}).setdefault(d["evidence_id"], []).append(d)

    for eid, by_evidence in seen_in.items():
        e = entities[eid]
        cites = [_cite("evidence", evidence[ev], evidence[ev]["title"]) for ev in by_evidence]
        cites += [_cite("detection", d, d["temp_id"], evidence_id=d["evidence_id"]) for ds in by_evidence.values() for d in ds]
        if len(by_evidence) >= 2:
            add("multi_evidence", f'{e["name"]} is identified in {len(by_evidence)} evidence items', "high", cites, [eid])

        # Cross-modal: seen in a photo/video AND named in a statement
        for m in mentions(e, data.statements):
            add("seen_and_mentioned",
                f'{e["name"]} (identified in {", ".join(evidence[ev]["title"] for ev in by_evidence)}) '
                f'is mentioned by {m["person_name"]} ({m["role"]}): "{m["snippet"].strip()}"',
                "high", cites + [{"kind": "statement", "id": m["statement_id"], "label": m["person_name"]}], [eid])

    # Seen together in the same evidence item
    together: dict[str, list[str]] = {}
    for eid, by_evidence in seen_in.items():
        for ev in by_evidence:
            together.setdefault(ev, []).append(eid)
    for ev, ids in together.items():
        for a, b in itertools.combinations(sorted(set(ids)), 2):
            add("seen_together", f'{entities[a]["name"]} and {entities[b]["name"]} appear together in "{evidence[ev]["title"]}"',
                "medium", [_cite("evidence", evidence[ev], evidence[ev]["title"])], [a, b])

    # Same entity at several places (timeline)
    places: dict[str, dict[str, dict]] = {}
    for ev in data.events:
        loc = (ev.get("location") or "").strip()
        for a in ev.get("actor_ids", []):
            if loc and a in entities:
                places.setdefault(a, {}).setdefault(normalize(loc), ev)
    for eid, by_place in places.items():
        if len(by_place) >= 2:
            stops = sorted(by_place.values(), key=lambda x: x.get("occurred_at") or "~")
            route = " → ".join(f'{s["location"]} ({(s.get("occurred_at") or "?").replace("T", " ")})' for s in stops)
            add("multiple_locations", f'{entities[eid]["name"]} appears at {len(stops)} locations: {route}', "medium",
                [_cite("event", s, s["title"]) for s in stops], [eid])

    # Same plate / phone / serial text in different evidence items (even before anyone labels them)
    by_value: dict[str, list[dict]] = {}
    for d in data.detections:
        for attr in d.get("attributes", []):
            if any(k in attr["name"].lower() for k in ID_ATTRIBUTES):
                value = re.sub(r"[^A-Z0-9]", "", attr["value"].upper())
                if len(value) >= 4:
                    by_value.setdefault(value, []).append(d)
    for value, dets in by_value.items():
        if len({d["evidence_id"] for d in dets}) >= 2:
            linked = {d.get("entity_id") for d in dets}
            note = "already linked to the same entity" if len(linked) == 1 and None not in linked else "consider linking them to one entity"
            add("shared_identifier", f'Identifier "{value}" appears in {len({d["evidence_id"] for d in dets})} evidence items ({note})',
                "high", [_cite("detection", d, d["temp_id"], evidence_id=d["evidence_id"]) for d in dets],
                sorted(i for i in linked if i))

    # Probable duplicates: same type and one name contained in the other
    for a, b in itertools.combinations(data.entities, 2):
        if a["type"] != b["type"]:
            continue
        names_a = [set(normalize(n).split()) for n in all_names(a)]
        names_b = [set(normalize(n).split()) for n in all_names(b)]
        if any(x and y and (x <= y or y <= x) for x in names_a for y in names_b):
            add("possible_duplicate", f'"{a["name"]}" and "{b["name"]}" may be the same {a["type"]} - review and merge if so',
                "medium", [_cite("entity", a, a["name"]), _cite("entity", b, b["name"])], [str(a["_id"]), str(b["_id"])])

    order = {"high": 0, "medium": 1, "low": 2}
    return sorted(results, key=lambda r: order[r["strength"]])
