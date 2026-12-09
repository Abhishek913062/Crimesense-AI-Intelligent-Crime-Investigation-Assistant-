"""Timeline events: WHO did WHAT, WHERE, WHEN, and which evidence shows it."""
import re
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.models.ai import Level
from app.models.case import CreatedBy

EventSource = Literal["manual", "metadata", "ai_evidence", "ai_statement"]
EventStatus = Literal["suggested", "confirmed", "rejected"]
TimePrecision = Literal["exact", "approximate", "date_only", "unknown"]

# "2026-10-10T21:30", "2026-10-10T21:30:15", "2026-10-10" or "" (unknown)
TIME_PATTERN = re.compile(r"^(\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2})?)?)?$")


def clean_time(value: str | None) -> str | None:
    if value is None:
        return None
    value = value.strip()
    if not TIME_PATTERN.match(value):
        raise ValueError("Use YYYY-MM-DD or YYYY-MM-DDTHH:MM")
    return value


class EventCreate(BaseModel):
    occurred_at: str = Field(default="", description="YYYY-MM-DDTHH:MM (local time), YYYY-MM-DD, or ''")
    precision: TimePrecision = "exact"
    title: str = Field(min_length=2, max_length=300)       # what happened
    description: str = Field(default="", max_length=3000)
    actor_ids: list[str] = Field(default_factory=list, max_length=30)  # who (entity ids)
    location: str = Field(default="", max_length=300)                  # where
    location_entity_id: str | None = None
    evidence_ids: list[str] = Field(default_factory=list, max_length=30)
    statement_ids: list[str] = Field(default_factory=list, max_length=30)
    confidence: Level = "medium"
    notes: str = Field(default="", max_length=3000)

    @field_validator("occurred_at")
    @classmethod
    def check_time(cls, v):
        return clean_time(v)


class EventUpdate(BaseModel):
    occurred_at: str | None = None
    precision: TimePrecision | None = None
    title: str | None = Field(default=None, min_length=2, max_length=300)
    description: str | None = Field(default=None, max_length=3000)
    actor_ids: list[str] | None = Field(default=None, max_length=30)
    location: str | None = Field(default=None, max_length=300)
    location_entity_id: str | None = None
    evidence_ids: list[str] | None = Field(default=None, max_length=30)
    statement_ids: list[str] | None = Field(default=None, max_length=30)
    confidence: Level | None = None
    status: EventStatus | None = None
    notes: str | None = Field(default=None, max_length=3000)

    @field_validator("occurred_at")
    @classmethod
    def check_time(cls, v):
        return clean_time(v)


class EventOut(EventCreate):
    id: str
    case_id: str
    time_text: str = ""
    actor_names: list[str] = []      # names the AI gave that are not (yet) linked to an entity
    detection_ids: list[str] = []
    source: EventSource
    status: EventStatus
    citations: list[dict] = []
    created_by: CreatedBy
    created_at: datetime
    updated_at: datetime


def event_out(doc: dict) -> EventOut:
    data = {k: v for k, v in doc.items() if k != "_id"}
    return EventOut(id=str(doc["_id"]), **data)
