"""Evidence request/response shapes."""
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.models.ai import EvidenceAnalysis
from app.models.case import CreatedBy

EvidenceType = Literal["photo", "video", "audio", "document", "physical", "digital", "forensic", "other"]
ReviewStatus = Literal["unreviewed", "in_review", "verified"]
ProcessingStatus = Literal["not_started", "processing", "done", "failed"]


class EvidenceUpdate(BaseModel):
    """Editable details (the file itself cannot be replaced)."""
    title: str | None = Field(default=None, min_length=1, max_length=200)
    evidence_type: EvidenceType | None = None
    description: str | None = Field(default=None, max_length=5000)
    collected_location: str | None = Field(default=None, max_length=300)
    collected_at: date | None = None
    review_status: ReviewStatus | None = None


class CustodyCreate(BaseModel):
    """One chain-of-custody step: who had the item, when, and what they did with it."""
    action: Literal["collected", "transferred", "examined", "stored", "returned", "other"]
    holder: str = Field(min_length=1, max_length=150)
    location: str = Field(default="", max_length=300)
    notes: str = Field(default="", max_length=1000)


class Processing(BaseModel):
    status: ProcessingStatus = "not_started"
    error: str = ""
    started_at: datetime | None = None
    finished_at: datetime | None = None
    detections: int = 0
    events: int = 0


class EvidenceOut(BaseModel):
    id: str
    case_id: str
    title: str
    evidence_type: EvidenceType
    description: str
    collected_location: str
    collected_at: date | None
    filename: str
    content_type: str
    size: int
    sha256: str | None = None      # fingerprint of the file at upload (proves it was not changed)
    metadata: dict = {}            # EXIF: taken_at, camera, GPS...
    custody: list[dict] = []
    review_status: ReviewStatus = "unreviewed"
    processing: Processing = Processing()
    visible_text: list[str] = []
    uploaded_by: CreatedBy
    created_at: datetime
    analysis: EvidenceAnalysis | None = None
    analyzed_at: datetime | None = None
    detection_counts: dict = {}    # {"pending": 2, "confirmed": 3, "rejected": 1} (filled by the route)


def evidence_out(doc: dict, detection_counts: dict | None = None) -> EvidenceOut:
    data = {k: v for k, v in doc.items() if k not in ("_id", "stored_name", "ai")}
    return EvidenceOut(id=str(doc["_id"]), detection_counts=detection_counts or {}, **data)
