"""Detections: things the AI found inside one evidence file (a face, a vehicle, a weapon...).

Each gets a temporary ID such as FACE_001. The AI never decides WHO it is -
an investigator reviews every detection and either links it to an entity ("FACE_001 is Kiran"),
corrects it, or rejects it as a false detection.
"""
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.models.ai import Attribute, DetectionKind, Level
from app.models.case import CreatedBy
from app.models.entity import EntityCreate, IdentityConfidence

DetectionStatus = Literal["pending", "confirmed", "rejected"]


class DetectionResolve(BaseModel):
    """Label a detection: link it to an existing entity OR create a new one."""
    entity_id: str | None = None
    new_entity: EntityCreate | None = None
    confidence: IdentityConfidence = "probable"  # how sure the officer is that it's this entity
    notes: str = Field(default="", max_length=2000)


class DetectionUpdate(BaseModel):
    """Correct a wrong detection (the AI's original values are kept for the audit trail)."""
    kind: DetectionKind | None = None
    label: str | None = Field(default=None, min_length=1, max_length=150)
    description: str | None = Field(default=None, max_length=2000)
    attributes: list[Attribute] | None = Field(default=None, max_length=40)
    notes: str | None = Field(default=None, max_length=2000)


class DetectionReject(BaseModel):
    notes: str = Field(default="", max_length=2000)


class DetectionOut(BaseModel):
    id: str
    case_id: str
    evidence_id: str
    temp_id: str
    kind: DetectionKind
    label: str
    description: str
    attributes: list[Attribute]
    box: list[int]          # [ymin, xmin, ymax, xmax] 0-1000, or []
    timestamps: list[str]   # video positions "MM:SS"
    ai_confidence: Level
    status: DetectionStatus
    entity_id: str | None = None
    link_confidence: IdentityConfidence | None = None
    notes: str = ""
    corrected: bool = False
    original: dict | None = None
    reviewed_by: CreatedBy | None = None
    reviewed_at: datetime | None = None
    created_at: datetime


def detection_out(doc: dict) -> DetectionOut:
    data = {k: v for k, v in doc.items() if k not in ("_id", "ai")}
    return DetectionOut(id=str(doc["_id"]), **data)
