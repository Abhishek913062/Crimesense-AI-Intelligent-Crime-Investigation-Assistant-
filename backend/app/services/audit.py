"""Audit trail: an append-only log of WHO changed WHAT, WHEN and WHY.

Every label, edit, merge, relationship and AI run calls `record(...)`.
Entries are never updated or deleted (they even survive deleting the case).

Tamper-evidence (simple "hash chain", the same idea a blockchain uses):
- each entry stores `hash` = SHA-256 of (its own content + the previous entry's hash)
- if anyone edits or deletes an old entry directly in MongoDB, the hashes no longer line up,
  and `verify_chain()` reports the first broken entry.
"""
import asyncio
import hashlib
import json
from datetime import datetime, timezone

from app.db import mongo

# Only one entry may be appended at a time, so every entry sees the right "previous hash".
# (Fine for one server process; a multi-server setup would use a DB transaction instead.)
_lock = asyncio.Lock()

GENESIS = "0" * 64  # "previous hash" of the very first entry


def json_safe(value):
    """Turn ObjectIds/datetimes into strings so the value can be hashed and stored."""
    return json.loads(json.dumps(value, default=str))


def _hash(entry: dict) -> str:
    content = {k: v for k, v in entry.items() if k not in ("_id", "hash")}
    content["at"] = entry["at"].isoformat()
    text = json.dumps(content, sort_keys=True, default=str)
    return hashlib.sha256(text.encode()).hexdigest()


def diff(before: dict | None, after: dict | None, fields: list[str] | None = None) -> dict:
    """{field: [old, new]} for the fields that changed."""
    before, after = before or {}, after or {}
    keys = fields or sorted(set(before) | set(after))
    return {k: [before.get(k), after.get(k)] for k in keys
            if k not in ("_id", "updated_at") and before.get(k) != after.get(k)}


def actor(user: dict | None) -> dict:
    if user is None:
        return {"id": "system", "name": "System"}
    return {"id": str(user["_id"]), "name": user["name"]}


async def record(
    user: dict | None,
    action: str,                 # e.g. "entity.merge", "detection.label", "ai.intelligence"
    case_id: str | None,
    target_type: str,            # e.g. "entity", "detection", "case"
    target_id: str | None,
    summary: str,                # one readable sentence, e.g. 'Labelled FACE_001 as "Kiran"'
    changes: dict | None = None,  # {field: [old, new]}
    reason: str = "",            # why the officer made the change (optional)
    meta: dict | None = None,    # extra info, e.g. which AI model was used
) -> None:
    async with _lock:
        last = await mongo.audit_log.find_one(sort=[("seq", -1)], projection={"seq": 1, "hash": 1})
        now = datetime.now(timezone.utc)
        entry = {
            "seq": (last["seq"] + 1) if last else 1,
            # MongoDB keeps only milliseconds, so cut them now (otherwise the hash won't match later)
            "at": now.replace(microsecond=now.microsecond // 1000 * 1000),
            "actor": actor(user),
            "action": action,
            "case_id": case_id,
            "target": {"type": target_type, "id": target_id},
            "summary": summary,
            "changes": json_safe(changes or {}),
            "reason": reason.strip(),
            "meta": json_safe(meta or {}),
            "prev_hash": last["hash"] if last else GENESIS,
        }
        entry["hash"] = _hash(entry)
        await mongo.audit_log.insert_one(entry)


async def verify_chain() -> dict:
    """Re-compute every hash. Returns {ok, checked, broken_at}."""
    prev, checked = GENESIS, 0
    async for entry in mongo.audit_log.find().sort("seq", 1):
        if entry["prev_hash"] != prev or _hash(entry) != entry["hash"]:
            return {"ok": False, "checked": checked, "broken_at": entry["seq"]}
        prev, checked = entry["hash"], checked + 1
    return {"ok": True, "checked": checked, "broken_at": None}


def entry_out(doc: dict) -> dict:
    data = {k: v for k, v in doc.items() if k != "_id"}
    data["id"] = str(doc["_id"])
    return data
