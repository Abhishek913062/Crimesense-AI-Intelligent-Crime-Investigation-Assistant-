# CrimeSense AI v2 – Architecture

This document explains **how the investigation platform is designed and why**, and what comes next.
It is written for the developer (and project examiners) – simple words, no hype.

---

## 1. Design principles

| Principle | What it means in the code |
|---|---|
| **AI proposes, the officer decides** | The AI never names a person. It creates *detections* (`FACE_001`) and *suggestions* (relationships, events). Only an officer turns them into facts. |
| **Every conclusion is grounded** | Every AI claim carries `citations` (`E1`, `S2`, `T3`...). The backend checks each one against the real case data and **drops invented ones** (`services/grounding.py`). Claims with no source are shown as "⚠ no source cited". |
| **Everything is traceable** | Every label, edit, merge, relationship and AI run writes an **append-only, hash-chained** audit entry: who, what, when, why (`services/audit.py`). |
| **One source of truth** | MongoDB holds the truth (with review status, notes, history). Neo4j holds a *copy* of the graph for graph questions. If they drift, "Resync graph" rebuilds Neo4j. |
| **Facts vs. suggestions** | Detections: `pending → confirmed / rejected`. Relationships & events: `suggested → confirmed / rejected`. The AI treats only confirmed items as facts. |

---

## 2. The investigation workflow

```
 COLLECT                    REVIEW (human-in-the-loop)            ANALYSE                         ACT
 ───────                    ──────────────────────────            ───────                         ───
 Upload evidence ──► Pipeline ──► Review queue ──► Entity register ──► Graph (Neo4j)        ──► Leads
   SHA-256 + EXIF      AI detects     label / link /    people, vehicles,   Timeline              Recommendations
                       FACE_001…      correct / reject  objects, places     Intelligence (cited)  Report (cited)
 Record statements ─────────────────► AI proposes entities, relationships, events (suggested)
                                                                            Correlation (rules + AI)
                                                    ▲                                                │
                                                    └──────────── Audit trail records everything ◄───┘
```

---

## 3. Data model (MongoDB)

| Collection | One document = | Key fields |
|---|---|---|
| `cases` | a case | case_number, status, priority |
| `evidence` | an uploaded file | **sha256**, **metadata** (EXIF time/camera/GPS), **processing** (status), **review_status** (unreviewed / in_review / verified), **custody** (chain of custody), analysis |
| `detections` | one thing found in one evidence file | **temp_id** (`FACE_001`), kind, label, attributes, **box** (0-1000 coords), timestamps (video), ai_confidence, **status** (pending / confirmed / rejected), **entity_id**, link_confidence, original (AI's first answer if corrected) |
| `entities` | a verified person / vehicle / weapon / object / location / organization / document / phone | name, **aliases**, type, role, **confidence** (confirmed / probable / possible / unverified), person_of_interest, origin, status (active / merged), merged_into |
| `relationships` | an arrow between two entities | source_id, target_id, relation (`FRIEND_OF`), confidence, **status** (suggested / confirmed / rejected), origin, citations |
| `events` | a timeline event | **occurred_at** (`YYYY-MM-DDTHH:MM`), precision, title (what), actor_ids (who), location (where), evidence_ids / statement_ids / detection_ids (proof), source (manual / metadata / ai_evidence / ai_statement), status |
| `leads` | an investigation task | title, priority, status (open / in_progress / done / dismissed), assigned_to, due_date, source, citations, outcome |
| `statements` | a witness / suspect statement | + **entity_id** (the speaker) |
| `analyses` | the latest AI result of one kind per case | kind (contradictions, alibis, intelligence, correlations, recommendations, report), result, **ai** (provider + model) |
| `audit_log` | one change (never edited, never deleted) | seq, at, actor, action, target, summary, **changes** {field: [old, new]}, **reason**, meta, **prev_hash**, **hash** |

### Why merge instead of delete?
A merged entity keeps `status: "merged"` and `merged_into`. Its detections, relationships, events
and leads move to the surviving entity, and its name becomes an alias. Nothing is lost, and the
audit trail can still explain where every piece came from.

---

## 4. Neo4j: what it is used for

Neo4j stores the graph as **nodes** `(:Entity:Person {id, name, case_id})` and **relationships**
`(Kiran)-[:FRIEND_OF]->(Sam)`. It is a *read model*: every change in MongoDB is copied there
(`services/graph.py → sync_entity / sync_relationship`). Questions it answers well:

| Question | Cypher idea | Where |
|---|---|---|
| How are Kiran and the car connected? | `shortestPath((a)-[*..6]-(b))` | Graph tab → "How are they connected?" |
| Who is near this suspect? | `(a)-[*1..2]-(b)` | Entity → "Show in graph" |
| Is this person in other cases? | same name / alias, different `case_id` | Graph tab → "Links to other cases" |

Try it yourself in the Neo4j Browser (http://localhost:7474):
`MATCH p = shortestPath((a:Entity {name:'Kiran'})-[*..6]-(b:Entity {name:'Sam'})) RETURN p`

---

## 5. Evidence Processing Pipeline

`services/pipeline/` – runs in the background after upload (the UI polls until it is done).

1. **Metadata (instant, no AI):** SHA-256 fingerprint, EXIF taken-at time, camera, GPS.
   A photo with a time automatically becomes a *suggested* timeline event.
2. **Vision AI (one call):** summary + clues, **detections** with bounding boxes (images) or
   timestamps (videos), **timed events** (CCTV clock / video position), readable text.
3. Detections get temporary IDs per case and kind (`FACE_001`, `VEHICLE_002`) and wait in the
   **review queue**. Re-running the pipeline replaces only *pending* detections – reviewed ones stay.

Adding a new step later = write `async def _run_xxx(ctx)` and add it to `STEPS`.

---

## 6. Case Intelligence & correlation

* **Context with refs** (`services/case_context.py → build_context`): the whole case as text, every item
  labelled `E1`, `S1`, `D1`, `N1`, `T1`. Officer identifications are marked as facts.
* **Intelligence** (`POST /cases/{id}/intelligence`): profiles (suspects first), evidence / event /
  relationship summaries, insights, gaps – all cited.
* **Correlation, two layers:**
  * **Rules** (`services/correlation.py`, no AI, always current): same entity in several evidence items,
    seen in CCTV **and** named in a statement, seen together, at several locations, same number plate in
    different files, probable duplicates.
  * **AI** (`POST /cases/{id}/correlations`): fuzzy matches the rules can't see, e.g. an *unlabelled*
    face that fits a witness description. Always a suggestion with a next step.
* Any insight / correlation / recommendation becomes a **lead** with one click (its citations come along).

---

## 7. Audit trail and integrity

* `audit.record(...)` is called by every write route. The officer's "why" travels in the
  `X-Change-Reason` header (the UI asks for it on important actions).
* **Hash chain:** `hash = SHA-256(entry content + previous hash)`. `GET /audit/verify` recomputes the
  chain; editing or deleting any old entry directly in MongoDB breaks it at that entry.
* Audit entries **survive case deletion** (a legal requirement in real systems).
* Evidence integrity: `GET /evidence/{id}/verify` re-hashes the file and compares it with the upload hash.

---

## 8. Roadmap – how the design scales to the next features

| Future feature | How it plugs in |
|---|---|
| **Face recognition** | New pipeline step: compute a face embedding per `face` detection (e.g. InsightFace), store it in a ChromaDB `faces` collection with `entity_id`. "Find similar faces" = vector search → *suggestion* in the review queue ("FACE_014 looks like Kiran, 0.91"). The officer still confirms. |
| **Vehicle / number-plate recognition** | Pipeline step with an ANPR model → `plate_number` attribute. The correlation rule *shared_identifier* already links equal plates across evidence. |
| **Geospatial mapping** | EXIF GPS is already stored. Add `geo: {lat, lng}` on events and location entities, a MongoDB `2dsphere` index, and a Leaflet map tab (events as pins, animated by time). |
| **Voice analysis** | Pipeline step: speech-to-text (Whisper) for audio/video → transcript becomes text evidence; speaker diarisation → `voice` detections linked to entities like faces. |
| **Multi-case linkage** | Already started: cross-case links by name/alias in Neo4j. Next: compare face embeddings, plates and phone numbers across cases; a "linked cases" graph. |
| **Agentic AI investigators** | LangGraph already coordinates specialists. Next: give agents *tools* (search entities, query Neo4j paths, read the timeline, create **suggested** leads) and a supervisor loop. Agents write only suggestions; the audit trail records their actions under an "AI agent" actor. |
| **Roles & permissions** | Add `role` to users (investigator, supervisor, analyst, viewer) and per-case teams; check in a dependency like `get_current_user`. Supervisors approve case closure. |
| **Scale-out** | Replace the in-process asyncio pipeline with a job queue (Redis + RQ/Celery or Arq) and move files to object storage (S3/MinIO). The audit lock becomes a MongoDB transaction. |
| **Evaluation** | Keep a labelled test set (demo_data) and measure detection precision, citation validity (dropped citations per run) and officer correction rate per model. |

---

## 9. Known limits (be honest in the viva)

* Bounding boxes come from a general multimodal LLM, not a dedicated detector: good enough for review, not for measurements.
* Video is sent whole to Gemini (max upload 15 MB); long CCTV needs frame sampling first.
* Background processing lives in the server process; a restart marks running jobs as failed (they can be re-run).
* The audit hash chain detects tampering inside MongoDB but cannot stop a database admin from rewriting the whole chain; production systems anchor the latest hash externally (e.g. a signed daily digest).
