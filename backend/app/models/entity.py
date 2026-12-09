"""Entities (verified people, vehicles, objects, places...) and the relationships between them.

MongoDB is the source of truth. Every change is also copied to Neo4j (services/graph.py),
which is used for graph questions such as "how is Kiran connected to this car?".
"""
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

from app.models.ai import Attribute, EntityType, Level
from app.models.case import CreatedBy

# How sure the INVESTIGATOR is about an identity or a relationship
IdentityConfidence = Literal["confirmed", "probable", "possible", "unverified"]
EntityOrigin = Literal["manual", "detection", "statement", "ai"]
RelationshipStatus = Literal["suggested", "confirmed", "rejected"]


class EntityCreate(BaseModel):
    name: str = Field(min_length=1, max_length=150)
    type: EntityType
    role: str = Field(default="", max_length=30)  # people: suspect, witness, victim, officer, other
    aliases: list[str] = Field(default_factory=list, max_length=30)
    description: str = Field(default="", max_length=3000)
    notes: str = Field(default="", max_length=5000)
    attributes: list[Attribute] = Field(default_factory=list, max_length=40)
    confidence: IdentityConfidence = "unverified"
    person_of_interest: bool = False


class EntityUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=150)
    type: EntityType | None = None
    role: str | None = Field(default=None, max_length=30)
    aliases: list[str] | None = Field(default=None, max_length=30)
    description: str | None = Field(default=None, max_length=3000)
    notes: str | None = Field(default=None, max_length=5000)
    attributes: list[Attribute] | None = Field(default=None, max_length=40)
    confidence: IdentityConfidence | None = None
    person_of_interest: bool | None = None


class EntityOut(EntityCreate):
    id: str
    case_id: str
    origin: EntityOrigin
    status: Literal["active", "merged"]
    merged_into: str | None = None
    avatar_detection_id: str | None = None
    avatar: dict | None = None  # {evidence_id, box, width, height} - to show a face/vehicle crop
    created_by: CreatedBy
    created_at: datetime
    updated_at: datetime


class MergeRequest(BaseModel):
    """Merge duplicates INTO this entity: their detections, relationships and events move over."""
    source_ids: list[str] = Field(min_length=1, max_length=20)


def entity_out(doc: dict, avatar: dict | None = None) -> EntityOut:
    data = {k: v for k, v in doc.items() if k != "_id"}
    return EntityOut(id=str(doc["_id"]), avatar=avatar, **data)


# ---------- Relationships ----------
class RelationshipCreate(BaseModel):
    source_id: str
    target_id: str
    relation: str = Field(min_length=2, max_length=40)  # e.g. FRIEND_OF (cleaned to UPPER_SNAKE_CASE)
    description: str = Field(default="", max_length=1000)
    confidence: IdentityConfidence = "probable"
    status: RelationshipStatus = "confirmed"


class RelationshipUpdate(BaseModel):
    relation: str | None = Field(default=None, min_length=2, max_length=40)
    description: str | None = Field(default=None, max_length=1000)
    confidence: IdentityConfidence | None = None
    status: RelationshipStatus | None = None


class RelationshipOut(BaseModel):
    id: str
    case_id: str
    source_id: str
    target_id: str
    relation: str
    description: str
    confidence: IdentityConfidence
    status: RelationshipStatus
    origin: Literal["manual", "ai"]
    ai_confidence: Level | None = None
    citations: list[dict] = []
    created_by: CreatedBy
    created_at: datetime
    updated_at: datetime


def relationship_out(doc: dict) -> RelationshipOut:
    data = {k: v for k, v in doc.items() if k != "_id"}
    return RelationshipOut(id=str(doc["_id"]), **data)
