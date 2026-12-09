"""Leads: open investigation tasks ("Trace owner of black Honda City", "Re-interview Sam")."""
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.models.ai import Level
from app.models.case import CreatedBy

LeadStatus = Literal["open", "in_progress", "done", "dismissed"]
LeadSource = Literal["manual", "recommendation", "correlation", "intelligence"]


class LeadCreate(BaseModel):
    title: str = Field(min_length=3, max_length=300)
    description: str = Field(default="", max_length=3000)
    priority: Level = "medium"
    source: LeadSource = "manual"
    assigned_to_id: str | None = None  # user id of the officer doing it
    due_date: date | None = None
    entity_ids: list[str] = Field(default_factory=list, max_length=20)
    evidence_ids: list[str] = Field(default_factory=list, max_length=20)
    citations: list[dict] = Field(default_factory=list, max_length=20)  # copied from the AI insight


class LeadUpdate(BaseModel):
    title: str | None = Field(default=None, min_length=3, max_length=300)
    description: str | None = Field(default=None, max_length=3000)
    priority: Level | None = None
    status: LeadStatus | None = None
    assigned_to_id: str | None = None
    due_date: date | None = None
    outcome: str | None = Field(default=None, max_length=3000)  # what was found when it was done


class LeadOut(BaseModel):
    id: str
    case_id: str
    title: str
    description: str
    priority: Level
    status: LeadStatus
    source: LeadSource
    assigned_to: CreatedBy | None = None
    due_date: date | None = None
    entity_ids: list[str]
    evidence_ids: list[str]
    citations: list[dict]
    outcome: str = ""
    created_by: CreatedBy
    created_at: datetime
    updated_at: datetime


def lead_out(doc: dict) -> LeadOut:
    data = {k: v for k, v in doc.items() if k != "_id"}
    return LeadOut(id=str(doc["_id"]), **data)
