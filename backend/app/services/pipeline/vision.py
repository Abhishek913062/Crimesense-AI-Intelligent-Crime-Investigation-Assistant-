"""The AI step of the pipeline: one call that describes the evidence AND lists every
face, person, vehicle, weapon, object, document and readable text in it."""
from app.models.ai import EvidenceProcessing
from app.services import llm

# File types the AI can look at
AI_TYPES = ("image/", "video/", "audio/", "application/pdf", "text/")


def accepts(mime: str) -> bool:
    return mime.startswith(AI_TYPES)


def _prompt(evidence: dict, case: dict) -> str:
    is_video = evidence["content_type"].startswith("video/")
    return f"""You are the evidence-processing engine of a police investigation system.

Case: {case['title']} ({case['crime_type']}) at {case.get('location') or 'unknown location'}
Incident date: {case.get('incident_date') or 'unknown'}
Case description: {case.get('description') or 'none'}
Evidence: "{evidence['title']}" (type: {evidence['evidence_type']}, file: {evidence['filename']})
Officer notes: {evidence.get('description') or 'none'}

1. Analyse it as a crime-scene / forensic analyst (summary, observations, clues, follow-up).
2. DETECTIONS: list every relevant face, person, vehicle, weapon, object, document, location and
   readable text. One entry per distinct thing (if the same person appears several times in a
   video, make ONE entry with all timestamps). Max 30 entries, most relevant first.
   - Give each a short neutral label ("Man in red jacket", "Black sedan").
   - NEVER guess who a person is or give them a name, even if a name is visible nearby -
     put visible names in `attributes` instead. The officer will identify people.
   - attributes: colour, clothing, build, make, model, plate_number, brand, text...
   {"- timestamps: the video positions (MM:SS) where it is visible. box_2d: empty list." if is_video else
    "- box_2d: the bounding box [ymin, xmin, ymax, xmax] scaled to 0-1000 (images only, else empty). timestamps: empty."}
   - A face and the full body of the same person: list the face as 'face' and skip the body,
     unless the body shows something important (clothing, a weapon).
3. EVENTS: things that happen at a known time (on-screen CCTV clock, video position, or a time
   written in a document). Use the detection labels as actors. Skip if nothing happens.
4. visible_text: every readable sign, plate, document line or timestamp."""


async def analyse(evidence: dict, case: dict, data: bytes) -> EvidenceProcessing:
    return await llm.generate_json(_prompt(evidence, case), EvidenceProcessing, file=(data, evidence["content_type"]))
