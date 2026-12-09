"""Shapes of the answers we ask the AI (Grok or Gemini) to return.

The AI is told to reply with JSON matching these classes exactly
(see services/llm.py -> generate_json), so the results are easy to save and show.

GROUNDING: every AI conclusion carries `citations` - short source refs such as E1 (evidence),
S2 (statement), T3 (timeline event), N4 (entity), D5 (detection). The backend checks them
against the real case data and drops any the AI made up (services/grounding.py).
"""
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

Level = Literal["low", "medium", "high"]

CITATIONS = "Source refs from the case text that support this, e.g. ['E1', 'S2', 'T3']. Never invent refs."

# What the evidence pipeline can detect (frontend: constants/cases.js DETECTION_KINDS)
DetectionKind = Literal["face", "person", "vehicle", "weapon", "object", "document", "location", "text", "other"]
# What a verified entity can be (frontend: ENTITY_TYPES)
EntityType = Literal["person", "vehicle", "weapon", "object", "location", "organization", "document", "phone", "other"]


class Attribute(BaseModel):
    name: str = Field(description="e.g. colour, clothing, plate_number, make, model, brand, text")
    value: str


# ---------- Evidence / crime scene ----------
class EvidenceAnalysis(BaseModel):
    summary: str = Field(description="2-3 sentence overview of what the evidence shows")
    observations: list[str] = Field(description="Concrete, visible or written facts")
    objects_detected: list[str] = Field(description="Notable objects, marks, documents or items")
    possible_clues: list[str] = Field(description="Details that may matter to the investigation, with reasoning")
    people_mentioned: list[str] = Field(description="People visible or named; empty if none")
    suggested_follow_up: list[str] = Field(description="Next forensic or investigative steps")
    confidence: Level


class DetectedItem(BaseModel):
    """One thing found in a photo/video/document. The investigator names it later."""
    kind: DetectionKind
    label: str = Field(description="Short neutral description, e.g. 'Man in red jacket', 'Black sedan'")
    description: str = Field(description="Appearance and what it is doing. NEVER guess who a person is.")
    attributes: list[Attribute]
    box_2d: list[int] = Field(description="Images only: [ymin, xmin, ymax, xmax] scaled 0-1000. Empty list otherwise")
    timestamps: list[str] = Field(description="Videos only: when it is visible, 'MM:SS'. Empty list otherwise")
    confidence: Level


class ObservedEvent(BaseModel):
    """Something that happens in the evidence at a known time."""
    time_text: str = Field(description="Time as shown, e.g. on-screen CCTV clock '21:42:10' or video position '01:15'")
    sort_key: str = Field(description="Best-guess 'YYYY-MM-DDTHH:MM' (use the case incident date for clock times); '' if unknown")
    action: str = Field(description="What happens, using detection labels for actors, e.g. 'Man in red jacket enters shop'")
    actors: list[str] = Field(description="Labels of the detections involved")
    location: str
    confidence: Level


class EvidenceProcessing(EvidenceAnalysis):
    """Full output of the evidence pipeline (one AI call)."""
    detections: list[DetectedItem]
    events: list[ObservedEvent]
    visible_text: list[str] = Field(description="Readable text: signs, plates, documents, on-screen timestamps")


# ---------- Statements ----------
class StatementAnalysis(BaseModel):
    summary: str
    key_claims: list[str] = Field(description="Main factual claims made by the person")
    people_mentioned: list[str]
    places_mentioned: list[str]
    times_mentioned: list[str] = Field(description="Times/dates exactly as stated")
    tone: str = Field(description="Overall tone, e.g. calm, nervous, evasive, cooperative")
    credibility_notes: list[str] = Field(description="Points that strengthen or weaken credibility")
    red_flags: list[str] = Field(description="Vague, inconsistent or suspicious parts; empty if none")
    follow_up_questions: list[str] = Field(description="Questions the officer should ask next")


class ExtractedEntity(BaseModel):
    existing_ref: str = Field(description="N-ref of an EXISTING entity if it is the same one (e.g. 'N3'), else ''")
    name: str = Field(description="Full name as used in the sources")
    type: EntityType
    role: str = Field(description="People: suspect, witness, victim, officer or other. Others: ''")
    aliases: list[str] = Field(description="Other names/spellings used for the same entity")
    description: str


class ExtractedRelationship(BaseModel):
    source: str = Field(description="Exact entity name (or N-ref)")
    target: str = Field(description="Exact entity name (or N-ref)")
    relation: str = Field(description="UPPER_SNAKE_CASE, e.g. KNOWS, FRIEND_OF, EMPLOYEE_OF, OWNS, WAS_AT, CALLED, SEEN_WITH")
    description: str
    confidence: Level
    citations: list[str] = Field(description=CITATIONS)


class ExtractedEvent(BaseModel):
    time_text: str = Field(description="Time exactly as stated")
    sort_key: str = Field(description="Best-guess 'YYYY-MM-DDTHH:MM'; '' if no time at all")
    action: str = Field(description="Who did what, e.g. 'Kiran entered the shop'")
    actors: list[str] = Field(description="Entity names involved")
    location: str
    confidence: Level
    citations: list[str] = Field(description=CITATIONS)


class StatementExtraction(BaseModel):
    entities: list[ExtractedEntity]
    relationships: list[ExtractedRelationship]
    events: list[ExtractedEvent]


# ---------- Contradictions ----------
class Contradiction(BaseModel):
    topic: str = Field(description="What the disagreement is about, e.g. 'Time of arrival'")
    source_a: str = Field(description="e.g. 'S1 - Ravi Kumar (witness)' or 'E2 - CCTV still'")
    claim_a: str
    source_b: str
    claim_b: str
    explanation: str = Field(description="Why these cannot both be true")
    severity: Level
    citations: list[str] = Field(description=CITATIONS)


class ContradictionReport(BaseModel):
    summary: str
    contradictions: list[Contradiction]
    consistent_points: list[str] = Field(description="Facts that all sources agree on")


# ---------- Alibis ----------
class AlibiCheck(BaseModel):
    person: str
    claimed_alibi: str
    verdict: Literal["supported", "contradicted", "unverified"]
    reasoning: str
    citations: list[str] = Field(description=CITATIONS)


class AlibiReport(BaseModel):
    alibis: list[AlibiCheck] = Field(description="One entry per suspect (or person) who gave an alibi")
    gaps: list[str] = Field(description="Unexplained periods or missing information in the timeline")


# ---------- Case intelligence ----------
class Claim(BaseModel):
    text: str
    citations: list[str] = Field(description=CITATIONS)


class PersonProfile(BaseModel):
    entity_ref: str = Field(description="N-ref of the person, e.g. 'N2'")
    name: str
    assessed_role: Literal["suspect", "person_of_interest", "witness", "victim", "other"]
    summary: str
    key_facts: list[Claim]
    movements: list[Claim] = Field(description="Where the person was and when")
    connections: list[Claim] = Field(description="Links to other people, vehicles, places")
    open_questions: list[str]
    concern_level: Level = Field(description="How much attention this person needs")


class EvidenceSummary(BaseModel):
    evidence_ref: str = Field(description="E-ref, e.g. 'E1'")
    title: str
    summary: str
    significance: Level
    citations: list[str] = Field(description=CITATIONS)


class EventSummary(BaseModel):
    title: str
    time: str
    summary: str
    citations: list[str] = Field(description=CITATIONS)


class Insight(BaseModel):
    text: str
    kind: Literal["pattern", "inconsistency", "connection", "gap", "risk", "lead"]
    confidence: Level
    citations: list[str] = Field(description=CITATIONS)


class CaseIntelligence(BaseModel):
    overview: Claim = Field(description="Short summary of the case as it stands")
    profiles: list[PersonProfile] = Field(description="Every person entity; suspects first")
    evidence_summaries: list[EvidenceSummary]
    event_summaries: list[EventSummary] = Field(description="The key events, in order")
    relationship_summaries: list[Claim] = Field(description="The important connections, one sentence each")
    insights: list[Insight] = Field(description="Most useful investigative insights, best first")
    information_gaps: list[str]


# ---------- Multi-evidence correlation (AI part) ----------
class CorrelationSuggestion(BaseModel):
    kind: Literal["possible_match", "same_entity", "co_location", "pattern", "conflict", "other"]
    description: str = Field(description="e.g. 'Unlabelled D4 (man, red jacket) fits the description of the man Ravi saw in S1'")
    confidence: Level
    suggested_action: str
    citations: list[str] = Field(description=CITATIONS)


class CorrelationReport(BaseModel):
    suggestions: list[CorrelationSuggestion]


# ---------- Legal RAG ----------
class LegalAnswer(BaseModel):
    answer: str = Field(description="Plain-language answer based only on the given legal extracts")
    cited_sources: list[str] = Field(description="Titles of the extracts actually used")


# ---------- Multi-agent recommendations ----------
class Recommendation(BaseModel):
    action: str
    reason: str
    priority: Level
    category: Literal["evidence", "witness", "suspect", "forensic", "legal", "other"]
    citations: list[str] = Field(description=CITATIONS)


class ApplicableLaw(BaseModel):
    law: str = Field(description="Section and act, e.g. 'BNS Section 303 - Theft'")
    why: str


class RecommendationReport(BaseModel):
    summary: str = Field(description="Where the investigation stands right now")
    recommendations: list[Recommendation]
    applicable_laws: list[ApplicableLaw]
    risks: list[str] = Field(description="Weak points, biases or things that could go wrong")


class AgentFinding(BaseModel):
    """Output of one specialist agent inside LangGraph."""
    findings: list[str]
    concerns: list[str]


class RecommendationRun(BaseModel):
    """What we save after the LangGraph run (final report + each agent's notes)."""
    report: RecommendationReport
    agents: dict[str, AgentFinding]
    legal_sources: list[str]


# ---------- Report ----------
class InvestigationReport(BaseModel):
    markdown: str = Field(description="The full report in Markdown with headings, lists and tables")


# ---------- Saved analysis wrapper ----------
class AnalysisOut(BaseModel):
    kind: str
    result: dict
    created_at: datetime
    created_by: str
    ai: dict | None = None  # provider + model that produced it
