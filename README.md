# CrimeSense AI

**An AI-assisted crime investigation platform where the AI proposes and the officer decides.**

CrimeSense AI helps investigators collect evidence, review what an AI finds in it, build a verified picture of people, places and events, and turn that picture into cited leads and reports. Every AI claim is checked against real case data, and every change is written to a tamper-evident audit trail.

> 🎓 Final-year project. Built for learning and demonstration, **not** for use in real casework.

---

## Table of contents

- [Key features](#key-features)
- [Design principles](#design-principles)
- [How an investigation flows](#how-an-investigation-flows)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Project structure](#project-structure)
- [Data model](#data-model)
- [Evidence processing pipeline](#evidence-processing-pipeline)
- [Intelligence and correlation](#intelligence-and-correlation)
- [Audit trail and integrity](#audit-trail-and-integrity)
- [Roadmap](#roadmap)
- [Known limits](#known-limits)
- [Documentation](#documentation)
- [License](#license)

---

## Key features

| # | Feature | What it does |
|---|---------|--------------|
| 1 | Login and case management | JWT login, create and manage cases |
| 2 | Evidence upload and scene analysis | SHA-256 and EXIF metadata, then vision AI finds faces, vehicles, objects and text |
| 3 | Statement analysis | Record witness and suspect statements, AI extracts entities, relationships and events |
| 4 | Contradiction detection | Finds conflicts across statements |
| 5 | Timeline and alibi checking | Rebuilds events in order and tests alibis against them |
| 6 | Entity relationship graph | Editable graph in Neo4j: shortest path, neighbourhood, cross-case links |
| 7 | Legal knowledge search | RAG over legal documents using ChromaDB |
| 8 | Investigation recommendations | LangGraph coordinates specialist AI agents |
| 9 | Automatic investigation report | Cited report generated from the case |
| 10 | Dashboard | Case statistics and charts |

Added in **v2** (investigation intelligence platform):

- Evidence pipeline with reviewable **detections** (`FACE_001`, `VEHICLE_002`, ...)
- Human-in-the-loop **entity resolution** (label, link, merge, reject)
- Timeline engine, **cited case intelligence** and **correlation** (rules + AI)
- **Leads** (investigation tasks) created in one click from any insight
- **Append-only, hash-chained audit trail**

---

## Design principles

| Principle | What it means in the code |
|-----------|---------------------------|
| **AI proposes, the officer decides** | The AI never names a person. It creates detections and suggestions. Only an officer turns them into facts. |
| **Every conclusion is grounded** | AI claims carry citations (`E1`, `S2`, `T3`, ...). The backend checks each one against real case data and drops invented ones. Claims with no source show as "⚠ no source cited". |
| **Everything is traceable** | Every label, edit, merge, relationship and AI run writes a hash-chained audit entry: who, what, when, why. |
| **One source of truth** | MongoDB holds the truth. Neo4j holds a copy of the graph for graph questions. If they drift, "Resync graph" rebuilds Neo4j. |
| **Facts vs. suggestions** | Detections go `pending → confirmed / rejected`. Relationships and events go `suggested → confirmed / rejected`. The AI treats only confirmed items as facts. |

---

## How an investigation flows

```mermaid
flowchart LR
    A["Upload evidence<br/>SHA-256 + EXIF"] --> B["Pipeline<br/>AI detects FACE_001 ..."]
    S["Record statements"] --> P["AI proposes entities,<br/>relationships, events"]
    B --> R["Review queue<br/>label / link / correct / reject"]
    P --> R
    R --> E["Entity register<br/>people, vehicles, places ..."]
    E --> G["Graph (Neo4j)"]
    E --> T["Timeline"]
    E --> I["Intelligence (cited)"]
    E --> C["Correlation<br/>rules + AI"]
    G --> L["Leads"]
    T --> L
    I --> L
    C --> L
    L --> O["Recommendations<br/>and Report (cited)"]
    O -.-> U[("Audit trail<br/>records everything")]
```

**Collect → Review (human-in-the-loop) → Analyse → Act**, with the audit trail recording every step.

---

## Tech stack

| Layer | Technology |
|-------|-----------|
| Frontend | React (Vite), Tailwind CSS v4, React Router, Recharts |
| Backend | Python FastAPI |
| Main database | MongoDB (users, cases, evidence, statements, entities, events, leads, audit log, ...) |
| Graph database | Neo4j (people, places, events and their relationships) |
| Vector database | ChromaDB (legal documents for RAG) |
| AI providers | Google Gemini (default, via `google-genai`) or xAI Grok (via the OpenAI-compatible SDK), chosen with `AI_PROVIDER` |
| Agents | LangGraph (multi-agent coordination) |
| Infrastructure | Docker Compose for MongoDB and Neo4j |

---

## Getting started

Everything runs locally. The commands below are for **Windows + PowerShell**.

### Prerequisites

- [Docker Desktop](https://www.docker.com/products/docker-desktop/)
- **Python 3.13** (3.14 is too new for some libraries such as ChromaDB)
- **Node.js** (current LTS) and npm
- An API key for Gemini (or Grok)

### 1. Clone the repository

```powershell
git clone https://github.com/<your-username>/<your-repo>.git
cd <your-repo>
```

### 2. Configure secrets

Secrets live in `backend/.env` (gitignored). Start from the template and add your own API key:

```powershell
copy backend\.env.example backend\.env
```

| Setting | Purpose |
|---------|---------|
| `AI_PROVIDER` | `gemini` (default) or `grok` |
| `GEMINI_MODEL` / `GROK_MODEL` | Model names. Always set them here, they are never hardcoded in the code |
| `GROK_BASE_URL` | OpenAI-compatible endpoint used for Grok |
| API key variables | Your own key for the provider you chose (see `.env.example` for the exact names) |

### 3. Start MongoDB and Neo4j

```powershell
docker compose --env-file backend/.env up -d
```

- MongoDB is exposed on host port **27018** (this avoids a clash with a local MongoDB service on 27017).
- Neo4j Browser is at <http://localhost:7474>.

### 4. Run the backend

```powershell
cd backend
py -3.13 -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload
```

- Health check (Mongo, Neo4j and the AI provider): <http://localhost:8000/health>
- Interactive API docs: <http://localhost:8000/docs>

### 5. Run the frontend

Open a second terminal:

```powershell
cd frontend
npm install
npm run dev
```

Open the URL Vite prints (usually <http://localhost:5173>), register or log in, and create your first case.

---

## Project structure

```text
.
├── docker-compose.yml        # MongoDB + Neo4j
├── docs/
│   └── ARCHITECTURE.md       # Design document and roadmap
├── backend/
│   ├── .env.example          # Placeholders only, never real keys
│   ├── data/                 # Uploads and Chroma data (gitignored)
│   └── app/
│       ├── main.py           # Registers all routers
│       ├── config.py         # Settings from .env (pydantic-settings)
│       ├── deps.py           # get_current_user, parse_object_id, change reason
│       ├── core/             # Password hashing + JWT
│       ├── db/               # mongo.py, neo4j.py (ping/close, indexes, counters)
│       ├── models/           # Pydantic schemas (ai, entity, detection, event, lead, ...)
│       ├── routes/           # health, auth, cases, evidence, statements, detections,
│       │                     # entities, relationships, events, leads, intelligence,
│       │                     # audit, analysis, legal, dashboard
│       └── services/
│           ├── llm.py            # generate_json(...) dispatches to Gemini or Grok
│           ├── case_context.py   # Builds the cited case text (E1, S1, D1, N1, T1)
│           ├── grounding.py      # Drops invented citations
│           ├── audit.py          # Hash-chained audit log
│           ├── entities.py       # Create, link, merge entities
│           ├── correlation.py    # Rule-based cross-evidence links
│           ├── graph.py          # Neo4j read model and queries
│           ├── agents.py         # LangGraph multi-agent recommendations
│           └── pipeline/         # metadata.py (SHA-256, EXIF), vision.py (AI detections)
└── frontend/
    └── src/
        ├── pages/            # Cases (list, form, detail + tabs), Dashboard, Legal search
        ├── components/       # Shared UI, badges, citations, graph view, crops
        ├── hooks/            # useAnalysis, useResource, useFileUrl
        ├── api/client.js     # API helpers (JWT, audit reason header)
        └── constants/        # Option lists, kept in sync with backend models
```

---

## Data model

MongoDB is the source of truth.

| Collection | One document is... |
|------------|--------------------|
| `cases` | a case |
| `evidence` | an uploaded file: SHA-256, EXIF metadata, processing status, review status, chain of custody |
| `detections` | one thing the AI found in one evidence file (`FACE_001`), with bounding box or video timestamps, confidence and status |
| `entities` | a verified person, vehicle, weapon, object, location, organization, document or phone |
| `relationships` | an arrow between two entities (`FRIEND_OF`), with confidence, status and citations |
| `events` | a timeline event with time, actors, location and proof (evidence, statements, detections) |
| `leads` | an investigation task with priority, status, assignee and outcome |
| `statements` | a witness or suspect statement, linked to the speaker entity |
| `analyses` | the latest AI result of one kind per case (contradictions, alibis, intelligence, correlations, recommendations, report) |
| `audit_log` | one change, never edited and never deleted |

**Why merge instead of delete?** A merged entity keeps `status: "merged"` and `merged_into`. Its detections, relationships, events and leads move to the surviving entity and its name becomes an alias. Nothing is lost, and the audit trail can still explain where every piece came from.

### What Neo4j is used for

Neo4j is a **read model**: every change in MongoDB is copied there. It answers graph questions well:

| Question | Where in the app |
|----------|------------------|
| How are Kiran and the car connected? | Graph tab, "How are they connected?" |
| Who is near this suspect? | Entity, "Show in graph" |
| Is this person in other cases? | Graph tab, "Links to other cases" |

Try it in the Neo4j Browser:

```cypher
MATCH p = shortestPath((a:Entity {name:'Kiran'})-[*..6]-(b:Entity {name:'Sam'})) RETURN p
```

---

## Evidence processing pipeline

Runs in the background after upload (the UI polls until it is done).

1. **Metadata** (instant, no AI): SHA-256 fingerprint, EXIF time, camera and GPS. A photo with a time automatically becomes a suggested timeline event.
2. **Vision AI** (one call): summary and clues, detections with bounding boxes (images) or timestamps (videos), timed events and readable text.
3. **Review queue**: detections get temporary IDs per case and kind (`FACE_001`, `VEHICLE_002`) and wait for an officer. Re-running the pipeline replaces only *pending* detections, so reviewed ones stay.

To add a step, write `async def _run_xxx(ctx)` and add it to `STEPS`.

---

## Intelligence and correlation

- **Case context** (`build_context`): the whole case as text, with every item labelled `E1`, `S1`, `D1`, `N1`, `T1`. Officer identifications are marked as facts.
- **Intelligence** (`POST /cases/{id}/intelligence`): profiles (suspects first), evidence, event and relationship summaries, insights and gaps, all cited.
- **Correlation** has two layers:
  - **Rules** (no AI, always current): same entity in several evidence items, seen in CCTV and named in a statement, seen together, at several locations, same number plate in different files, probable duplicates.
  - **AI** (`POST /cases/{id}/correlations`): fuzzy matches the rules cannot see, for example an unlabelled face that fits a witness description. Always a suggestion with a next step.
- Any insight, correlation or recommendation becomes a **lead** with one click, and its citations come along.

---

## Audit trail and integrity

- Every write route calls `audit.record(...)`. The officer's reason travels in the `X-Change-Reason` header (the UI asks for it on important actions).
- **Hash chain:** `hash = SHA-256(entry content + previous hash)`. `GET /audit/verify` recomputes the chain, so editing or deleting an old entry directly in MongoDB breaks it at that entry.
- Audit entries **survive case deletion**.
- **Evidence integrity:** `GET /evidence/{id}/verify` re-hashes the file and compares it with the hash taken at upload.

**Access rule:** all logged-in officers can view and edit all cases. Only the creator can delete a case or its evidence, statements, entities and leads.

---

## Roadmap

| Future feature | How it plugs in |
|----------------|-----------------|
| Face recognition | New pipeline step computes face embeddings (e.g. InsightFace) stored in ChromaDB. "Find similar faces" becomes a suggestion in the review queue. The officer still confirms. |
| Vehicle / number-plate recognition | ANPR pipeline step writes a `plate_number` attribute. The `shared_identifier` rule already links equal plates. |
| Geospatial mapping | EXIF GPS is already stored. Add `geo` on events and locations, a 2dsphere index and a Leaflet map tab. |
| Voice analysis | Speech-to-text (Whisper) for audio and video, plus speaker diarisation linked to entities. |
| Multi-case linkage | Compare face embeddings, plates and phone numbers across cases and show a "linked cases" graph. |
| Agentic AI investigators | Give LangGraph agents tools (search entities, query Neo4j paths, read the timeline, create suggested leads). Agents write only suggestions, logged under an "AI agent" actor. |
| Roles and permissions | Roles (investigator, supervisor, analyst, viewer) and per-case teams. Supervisors approve case closure. |
| Scale-out | Job queue (Redis + RQ/Celery/Arq) and object storage (S3/MinIO). |
| Evaluation | A labelled test set to measure detection precision, citation validity and officer correction rate per model. |

---

## Known limits

- Bounding boxes come from a general multimodal LLM, not a dedicated detector. They are good enough for review, not for measurements.
- Video is sent whole to Gemini (15 MB upload limit). Long CCTV would need frame sampling first.
- Background processing lives in the server process. A restart marks running jobs as failed (they can be re-run).
- The audit hash chain detects tampering inside MongoDB but cannot stop a database admin from rewriting the whole chain. Production systems anchor the latest hash externally, for example with a signed daily digest.

---

## Documentation

See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the full design explanation, data model and roadmap.

---

## License

Add your license here (for example MIT) and a `LICENSE` file to the repository.

## Author

Built by **<your name>** as a final-year project.
