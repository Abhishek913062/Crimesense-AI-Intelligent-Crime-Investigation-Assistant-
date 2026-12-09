"""Grounding = every AI conclusion must point at real case data.

The AI answers with refs like ["E1", "S2"]. `ground()` walks through the answer and replaces
each list of refs with real links:  {"ref": "E1", "kind": "evidence", "id": "...", "label": "..."}.
Refs that don't exist (the AI made them up) are DROPPED and counted, so the UI can warn
"2 citations could not be verified". A claim left with no citations is shown as "unsupported".
"""
import re

REF = re.compile(r"\b([ESDNT]\d{1,4})\b")


def resolve(raw: list, refs: dict[str, dict]) -> tuple[list[dict], int]:
    """['E1', 'S9 (nope)'] -> ([{...E1...}], 1 dropped)."""
    found, dropped, seen = [], 0, set()
    for item in raw:
        matches = REF.findall(str(item).upper())
        if not matches:
            dropped += 1
        for ref in matches:
            if ref in refs and ref not in seen:
                seen.add(ref)
                found.append(refs[ref])
            elif ref not in refs:
                dropped += 1
    return found, dropped


def ground(data, refs: dict[str, dict]) -> tuple[object, int]:
    """Resolve every `citations` list (and every `*_ref` field) inside an AI result."""
    dropped = 0

    def walk(node):
        nonlocal dropped
        if isinstance(node, list):
            return [walk(x) for x in node]
        if not isinstance(node, dict):
            return node
        out = {}
        for key, value in node.items():
            if key == "citations" and isinstance(value, list):
                out[key], n = resolve(value, refs)
                dropped += n
            elif key.endswith("_ref") and isinstance(value, str):
                out[key] = value
                hits, _ = resolve([value], refs)
                out[key[:-4]] = hits[0] if hits else None  # e.g. entity_ref -> entity
            else:
                out[key] = walk(value)
        return out

    return walk(data), dropped


def ref_to_id(ref_or_name: str, refs: dict[str, dict], kind: str) -> str | None:
    """'N3' -> the entity id (only if it's that kind)."""
    hits, _ = resolve([ref_or_name], refs)
    return hits[0]["id"] if hits and hits[0]["kind"] == kind else None
