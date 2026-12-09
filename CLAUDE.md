# CrimeSense AI – Intelligent Crime Investigation Assistant

Final-year project. The developer is a **beginner**: comfortable with MongoDB and the
Gemini API, **new to Neo4j, ChromaDB and LangGraph**. When using those, explain in simple words.

## Tech stack
- **Frontend:** React (Vite) + Tailwind CSS v4 + React Router — `frontend/`
- **Backend:** Python FastAPI — `backend/app/`
- **MongoDB:** users, cases, evidence, statements
- **Neo4j:** people / places / events and their relationships
- **ChromaDB:** legal documents for RAG
- **AI:** chosen with `AI_PROVIDER` in `.env` – `gemini` (default, in use; `google-genai`) or `grok` (xAI via `openai` SDK, OpenAI-compatible `GROK_BASE_URL`; user's xAI account has no credits, budget ~$5).
  Model names come from `GROK_MODEL` / `GEMINI_MODEL` in `.env` — **never hardcode them**
- **LangGraph:** coordinates specialized AI agents

## Rules
- Windows + PowerShell. Everything runs locally.
- MongoDB and Neo4j run via `docker-compose.yml` (`docker compose --env-file backend/.env up -d`).
- Secrets live in `backend/.env` (gitignored). Keep `backend/.env.example` updated with placeholders. The user adds their own API key.
- All 10 features are built (on 2026-10-18 the user asked to finish everything at once instead of phase by phase).
  For new changes: give exact test steps at the end.
- Keep code simple and modular, with short comments.
- Docker MongoDB is on host port **27018** (a local MongoDB Windows service already uses 27017).
- Python 3.13 for the backend venv (3.14 is too new for some libraries, e.g. ChromaDB).

## Backend layout
- `app/config.py` – settings from `.env` (pydantic-settings)
- `app/db/` – one module per database (`mongo.py`, `neo4j.py`), each exposes `ping()` / `close()`.
  `mongo.py` also exposes collections (`users`, `cases`, `counters`), `ensure_indexes()`, `next_sequence()`
- `app/core/security.py` – bcrypt password hashing + JWT create/decode
- `app/deps.py` – `get_current_user` (protects routes), `parse_object_id`
- `app/models/` – Pydantic request/response schemas + `*_out(doc)` converters from Mongo docs.
  `ai.py` = shapes Gemini must return (structured JSON output; AI conclusions carry `citations`);
  `entity.py` (+ relationships), `detection.py`, `event.py`, `lead.py`
- `app/services/` – `llm.py` (**use this**: `generate_json(prompt, Schema, file=(bytes, mime))`, `ping()`, `ai_meta()`; dispatches to `grok.py` or `gemini.py`),
  `case_context.py` (`load_case_data` → `CaseData`, `build_context` → case text with refs E1/S1/D1/N1/T1 + refs map, `save_analysis` also audits),
  `grounding.py` (`ground()` resolves AI citations, drops invented ones), `audit.py` (`record()` hash-chained audit log, `diff()`, `verify_chain()`),
  `entities.py` (create / link detection / merge / mentions / speaker entity / avatars), `correlation.py` (rule-based cross-evidence links),
  `pipeline/` (evidence processing: `metadata.py` SHA-256 + EXIF, `vision.py` AI detections; runs as a background task),
  `graph.py` (Neo4j **read model**: `sync_entity/sync_relationship/rebuild_case`, shortest path, neighbourhood, cross-case), `agents.py` (LangGraph multi-agent recommendations)
- `app/routes/` – `health`, `auth`, `cases`, `evidence` (+process, verify, custody), `statements` (+contradictions), `detections` (resolve/correct/reject/reset),
  `entities` (+merge, `/extract` AI proposals), `relationships` (+graph, resync, path), `events` (timeline + alibis), `leads` (+`/officers`),
  `intelligence` (intelligence, correlations, `/overview`), `audit`, `analysis` (recommendations, report), `legal`, `dashboard`; registered in `app/main.py`
- **Rules for v2 code:** every write route calls `audit.record(...)` (reason from the `change_reason` dependency = `X-Change-Reason` header);
  entity/relationship writes also call `graph.sync_*`; AI never names people – detections/suggestions need an officer;
  AI prompts use `build_context` and results go through `ground()`.
- Case-wide AI results are stored in `analyses` (one doc per `case_id` + `kind`, replaced on re-run; kinds: contradictions, alibis, intelligence, correlations, recommendations, report).
- MongoDB is the source of truth for entities/relationships; Neo4j is a copy ("Resync graph" rebuilds it). Detection temp IDs use counters `det:<case_id>:<PREFIX>`.
- Evidence files: `backend/data/uploads/<case_id>/<random name>` (gitignored, like `backend/data/chroma`).
- Access rule: all logged-in officers can view/edit all cases; only the creator can delete
  (same for evidence/statements/entities/leads: only the creator can delete). Deleting a case removes its evidence, statements, detections, entities,
  relationships, events, leads, analyses, files and graph – but **never the audit log**.
- Dates: `incident_date` stored as "YYYY-MM-DD" string (`model_dump(mode="json")`); timestamps as UTC datetimes.

## Frontend layout
- `src/pages/` – full pages (`cases/` = list, form, detail; `cases/tabs/` = one component per case tab,
  open tab kept in `?tab=`, focused item in `&focus=<id>`; `cases/evidence/` = `MediaViewer`, `DetectionCard`;
  `cases/caseNav.js` = context: `go(tab, id)`, `entities`, `entityById`, `reloadEntities`), `Dashboard.jsx` (Recharts), `LegalSearch.jsx`
- `src/components/` – shared UI (`ui.jsx` incl. `askReason`, `Modal`, `StatTile`; `Badges.jsx` incl. `OptionBadge`; `Citations.jsx`, `Crop.jsx`
  (detection crop / entity avatar), `EntityChip.jsx`, `GraphView.jsx`, `CreateLeadButton.jsx`)
- `src/hooks/useAnalysis.js` – GET/POST a saved case analysis; `useResource.js` – GET + reload; `useFileUrl.js` – cached evidence blob URLs
- `src/api/client.js` – `apiGet/apiPost/apiPut/apiDelete/apiUpload` (FormData), `apiFileUrl` (protected file → blob URL); attaches JWT, logs out on 401;
  `apiPost/apiPut/apiDelete(path, body, { reason })` sends the audit "why"
- `src/auth.js` – token + user in localStorage
- `src/constants/cases.js` – option lists (keep in sync with `backend/app/models/case.py`, `evidence.py`, `statement.py`, `entity.py`, `event.py`, `lead.py`, `ai.py`)
- Design doc + roadmap: `docs/ARCHITECTURE.md`

## Final features
1. Login + case management
2. Evidence upload and crime scene analysis
3. Witness/suspect statement analysis
4. Contradiction detection across statements
5. Timeline reconstruction + alibi checking
6. Entity relationship graph (Neo4j)
7. Legal knowledge search (RAG)
8. AI investigation recommendations
9. Automatic investigation report
10. Dashboard with case stats and charts

## Phase plan
| Phase | Scope | Status |
|---|---|---|
| 1 | Folder structure, docker-compose, FastAPI `/health` (Mongo + Neo4j + Gemini), React login page + empty dashboard layout, README | ✅ Done – tested by user |
| 2 | Real login (JWT, users in MongoDB) + case management CRUD | ✅ Done – tested by user |
| 3 | Evidence upload + crime scene analysis (Gemini) | ✅ Built 2026-10-18 – awaiting user test |
| 4 | Statement analysis + contradiction detection | ✅ Built 2026-10-18 – awaiting user test |
| 5 | Timeline reconstruction + alibi checking | ✅ Built 2026-10-18 – awaiting user test |
| 6 | Entity relationship graph (Neo4j) + graph view in React | ✅ Built 2026-10-18 – awaiting user test |
| 7 | Legal knowledge search – RAG with ChromaDB | ✅ Built 2026-10-18 – awaiting user test |
| 8 | LangGraph multi-agent coordination + investigation recommendations | ✅ Built 2026-10-18 – awaiting user test |
| 9 | Automatic investigation report | ✅ Built 2026-10-18 – awaiting user test |
| 10 | Dashboard stats and charts | ✅ Built 2026-10-18 – awaiting user test |
| v2 | Investigation intelligence platform: evidence pipeline + detections, human-in-the-loop entity resolution, editable graph, timeline engine, cited intelligence, correlation, leads, command centre, audit trail | ✅ Built 2026-10-19 – backend smoke-tested + real Gemini run, UI driven in Edge; awaiting user test |
