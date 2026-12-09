"""Witness / suspect statement request/response shapes."""
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.models.ai import StatementAnalysis
from app.models.case import CreatedBy

PersonRole = Literal["witness", "suspect", "victim", "officer", "other"]


class StatementCreate(BaseModel):
    person_name: str = Field(min_length=1, max_length=150)
    role: PersonRole
    content: str = Field(min_length=10, max_length=20000)
    statement_date: date | None = None


class StatementUpdate(BaseModel):
    person_name: str | None = Field(default=None, min_length=1, max_length=150)
    role: PersonRole | None = None
    content: str | None = Field(default=None, min_length=10, max_length=20000)
    statement_date: date | None = None


class StatementOut(StatementCreate):
    id: str
    case_id: str
    recorded_by: CreatedBy
    entity_id: str | None = None  # the person entity who gave this statement
    created_at: datetime
    updated_at: datetime
    analysis: StatementAnalysis | None = None
    analyzed_at: datetime | None = None


def statement_out(doc: dict) -> StatementOut:
    data = {k: v for k, v in doc.items() if k != "_id"}
    return StatementOut(id=str(doc["_id"]), **data)
