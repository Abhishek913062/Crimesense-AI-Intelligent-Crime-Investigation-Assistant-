"""Read the audit trail (it can never be edited through the API)."""
from fastapi import APIRouter, Depends, Query

from app.db import mongo
from app.deps import get_current_user
from app.services import audit

router = APIRouter(tags=["audit"], dependencies=[Depends(get_current_user)])


@router.get("/cases/{case_id}/audit")
async def case_audit(
    case_id: str,
    target_id: str | None = None,
    action: str | None = Query(None, description="Prefix, e.g. 'entity' or 'ai'"),
    before_seq: int | None = Query(None, description="For paging: entries older than this"),
    limit: int = Query(100, ge=1, le=500),
):
    query: dict = {"case_id": case_id}
    if target_id:
        query["target.id"] = target_id
    if action:
        query["action"] = {"$regex": f"^{action.replace('.', '[.]')}"}
    if before_seq:
        query["seq"] = {"$lt": before_seq}
    docs = await mongo.audit_log.find(query).sort("seq", -1).limit(limit).to_list()
    return [audit.entry_out(d) for d in docs]


@router.get("/audit/verify")
async def verify(user: dict = Depends(get_current_user)):
    """Check the hash chain of the WHOLE audit log (detects edited or deleted entries)."""
    return await audit.verify_chain()
