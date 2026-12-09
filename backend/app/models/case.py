"""Case request/response shapes."""
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field

CaseStatus = Literal["open", "under_investigation", "closed"]
Priority = Literal["low", "medium", "high"]
CrimeType = Literal[
    "theft", "burglary", "robbery", "assault", "homicide",
    "fraud", "cybercrime", "drugs", "vandalism", "other",
]


class CaseCreate(BaseModel):
    title: str = Field(min_length=3, max_length=200)
    description: str = Field(default="", max_length=5000)
    crime_type: CrimeType
    location: str = Field(default="", max_length=300)
    incident_date: date | None = None
    status: CaseStatus = "open"
    priority: Priority = "medium"


class CaseUpdate(BaseModel):
    """Every field optional: only the fields you send are changed."""
    title: str | None = Field(default=None, min_length=3, max_length=200)
    description: str | None = Field(default=None, max_length=5000)
    crime_type: CrimeType | None = None
    location: str | None = Field(default=None, max_length=300)
    incident_date: date | None = None
    status: CaseStatus | None = None
    priority: Priority | None = None


class CreatedBy(BaseModel):
    id: str
    name: str


class CaseOut(CaseCreate):
    id: str
    case_number: str
    created_by: CreatedBy
    created_at: datetime
    updated_at: datetime


def case_out(doc: dict) -> CaseOut:
    """Convert a MongoDB case document to the API shape."""
    data = {k: v for k, v in doc.items() if k != "_id"}
    return CaseOut(id=str(doc["_id"]), **data)
