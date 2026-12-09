"""Witness/suspect statements, statement analysis and contradiction detection."""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Response, status
from pymongo import ReturnDocument

from app.db import mongo
from app.deps import change_reason, get_current_user, parse_object_id
from app.models.ai import AnalysisOut, ContradictionReport, StatementAnalysis
from app.models.statement import StatementCreate, StatementOut, StatementUpdate, statement_out
from app.services import audit, entities, llm
from app.services.case_context import build_context, get_analysis, get_case_or_404, load_case_data, save_analysis
from app.services.grounding import ground

router = APIRouter(tags=["statements"], dependencies=[Depends(get_current_user)])


async def _get_statement(statement_id: str) -> dict:
    doc = await mongo.statements.find_one({"_id": parse_object_id(statement_id)})
    if doc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Statement not found")
    return doc


@router.post("/cases/{case_id}/statements", response_model=StatementOut, status_code=status.HTTP_201_CREATED)
async def create_statement(case_id: str, body: StatementCreate, user: dict = Depends(get_current_user)):
    case_id = str((await get_case_or_404(case_id))["_id"])
    now = datetime.now(timezone.utc)
    doc = body.model_dump(mode="json")
    doc.update(
        case_id=case_id,
        recorded_by={"id": str(user["_id"]), "name": user["name"]},
        created_at=now,
        updated_at=now,
        analysis=None,
        analyzed_at=None,
    )
    # The person who spoke is a known identity: link them to (or create) a person entity
    doc["entity_id"] = await entities.ensure_speaker_entity(case_id, doc, user)
    result = await mongo.statements.insert_one(doc)
    doc["_id"] = result.inserted_id
    await audit.record(user, "statement.create", case_id, "statement", str(doc["_id"]),
                       f'Recorded statement of {doc["person_name"]} ({doc["role"]})', meta={"entity_id": doc["entity_id"]})
    return statement_out(doc)


@router.get("/cases/{case_id}/statements", response_model=list[StatementOut])
async def list_statements(case_id: str):
    cursor = mongo.statements.find({"case_id": case_id}).sort("created_at", 1)
    return [statement_out(d) async for d in cursor]


@router.put("/statements/{statement_id}", response_model=StatementOut)
async def update_statement(statement_id: str, body: StatementUpdate,
                           user: dict = Depends(get_current_user), reason: str = Depends(change_reason)):
    changes = {
        k: v for k, v in body.model_dump(mode="json", exclude_unset=True).items()
        if v is not None or k == "statement_date"
    }
    if not changes:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "No fields to update")
    changes["updated_at"] = datetime.now(timezone.utc)
    if "content" in changes:
        # Old analysis no longer matches the new text
        changes.update(analysis=None, analyzed_at=None)
    before = await _get_statement(statement_id)
    doc = await mongo.statements.find_one_and_update(
        {"_id": before["_id"]}, {"$set": changes}, return_document=ReturnDocument.AFTER
    )
    await audit.record(user, "statement.update", doc["case_id"], "statement", statement_id,
                       f'Edited statement of {doc["person_name"]}',
                       changes=audit.diff(before, doc, list(body.model_fields_set)), reason=reason)
    return statement_out(doc)


@router.delete("/statements/{statement_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_statement(statement_id: str, user: dict = Depends(get_current_user), reason: str = Depends(change_reason)):
    doc = await _get_statement(statement_id)
    if doc["recorded_by"]["id"] != str(user["_id"]):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Only the officer who recorded this statement can delete it")
    await mongo.statements.delete_one({"_id": doc["_id"]})
    await mongo.events.update_many({"statement_ids": statement_id}, {"$pull": {"statement_ids": statement_id}})
    await audit.record(user, "statement.delete", doc["case_id"], "statement", statement_id,
                       f'Deleted statement of {doc["person_name"]}', reason=reason)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/statements/{statement_id}/analyze", response_model=StatementOut)
async def analyze_statement(statement_id: str, user: dict = Depends(get_current_user)):
    doc = await _get_statement(statement_id)
    case = await get_case_or_404(doc["case_id"])
    prompt = f"""Analyse this {doc['role']} statement for the case "{case['title']}" ({case['crime_type']}).
Case description: {case.get('description') or 'none'}

Statement by {doc['person_name']} ({doc['role']}), given on {doc.get('statement_date') or 'unknown date'}:
\"\"\"
{doc['content']}
\"\"\"

Extract the key claims, people, places and times. Comment on tone and credibility,
flag vague or suspicious parts, and suggest follow-up questions."""

    analysis = await llm.generate_json(prompt, StatementAnalysis)
    updated = await mongo.statements.find_one_and_update(
        {"_id": doc["_id"]},
        {"$set": {"analysis": analysis.model_dump(mode="json"), "analyzed_at": datetime.now(timezone.utc)}},
        return_document=ReturnDocument.AFTER,
    )
    await audit.record(user, "ai.statement_analysis", doc["case_id"], "statement", statement_id,
                       f'AI analysed the statement of {doc["person_name"]}', meta=llm.ai_meta())
    return statement_out(updated)


# ---------- Contradiction detection (across all statements + evidence) ----------
@router.post("/cases/{case_id}/contradictions", response_model=AnalysisOut)
async def detect_contradictions(case_id: str, user: dict = Depends(get_current_user)):
    data = await load_case_data(case_id)
    if len(data.statements) < 2 and not (data.statements and data.evidence):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Add at least two statements (or one statement and some evidence) first",
        )
    text, refs = build_context(data)
    prompt = f"""{text}

Compare all statements with each other, with the evidence (incl. detections) and with the timeline.
List every contradiction (different times, places, people, sequence of events, descriptions).
Name sources with their ref and label, e.g. "S1 - Ravi Kumar (witness)", and cite the refs.
Rate the severity by how much it matters for the case. Also list facts all sources agree on.
If there are no contradictions, return an empty list."""
    report = await llm.generate_json(prompt, ContradictionReport)
    result, dropped = ground(report.model_dump(mode="json"), refs)
    result["dropped_citations"] = dropped
    return await save_analysis(case_id, "contradictions", result, user,
                               f"AI found {len(report.contradictions)} contradictions")


@router.get("/cases/{case_id}/contradictions", response_model=AnalysisOut | None)
async def get_contradictions(case_id: str):
    return await get_analysis(case_id, "contradictions")
