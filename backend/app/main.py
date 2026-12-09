"""CrimeSense AI - FastAPI entry point.

Run from the backend/ folder:  uvicorn app.main:app --reload
"""
import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import settings
from app.db import chroma, mongo, neo4j
from app.routes import (
    analysis, audit, auth, cases, dashboard, detections, entities, events, evidence, health,
    intelligence, leads, legal, relationships, statements,
)
from app.services import pipeline

logging.basicConfig(level=logging.INFO)
logging.getLogger("neo4j").setLevel(logging.WARNING)  # hide Neo4j's query performance hints
log = logging.getLogger(__name__)


async def _seed_legal_docs():
    """Load the built-in legal documents into ChromaDB (first start only)."""
    try:
        await asyncio.to_thread(chroma.seed_if_empty)
    except Exception as e:
        log.warning("Could not load legal documents into ChromaDB: %s", e)


@asynccontextmanager
async def lifespan(app: FastAPI):
    await mongo.ensure_indexes()
    await pipeline.reset_stuck()
    # Runs in the background so the server starts at once (first run downloads the embedding model)
    seed_task = asyncio.create_task(_seed_legal_docs())
    yield
    seed_task.cancel()
    # Close database connections when the server stops
    await mongo.close()
    await neo4j.close()


app = FastAPI(title="CrimeSense AI", version="2.0.0", lifespan=lifespan)

# Allow the React dev server to call this API
app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_url],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health.router)
app.include_router(auth.router)
app.include_router(cases.router)
app.include_router(evidence.router)
app.include_router(statements.router)
app.include_router(detections.router)
app.include_router(entities.router)
app.include_router(relationships.router)
app.include_router(events.router)
app.include_router(leads.router)
app.include_router(intelligence.router)
app.include_router(audit.router)
app.include_router(analysis.router)
app.include_router(legal.router)
app.include_router(dashboard.router)


@app.get("/")
async def root():
    return {"message": "CrimeSense AI API is running. See /health and /docs."}
