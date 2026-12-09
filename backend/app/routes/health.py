"""GET /health - checks MongoDB, Neo4j, ChromaDB and the AI provider (Grok or Gemini)."""
import asyncio

from fastapi import APIRouter

from app.db import chroma, mongo, neo4j
from app.services import llm

router = APIRouter()

TIMEOUT_SECONDS = 5


async def _check(ping_fn) -> dict:
    """Run one check and turn the result (or error) into a small dict."""
    try:
        result = await asyncio.wait_for(ping_fn(), timeout=TIMEOUT_SECONDS)
        info = {"ok": True}
        if result is not None:
            info["info"] = result
        return info
    except asyncio.TimeoutError:
        return {"ok": False, "error": f"Timed out after {TIMEOUT_SECONDS}s"}
    except Exception as e:
        return {"ok": False, "error": str(e) or type(e).__name__}


async def _chroma_ping() -> str:
    count = await asyncio.to_thread(chroma.ping)
    return f"{count} legal chunks"


@router.get("/health")
async def health():
    # Run all checks at the same time
    mongo_res, neo4j_res, chroma_res, ai_res = await asyncio.gather(
        _check(mongo.ping), _check(neo4j.ping), _check(_chroma_ping), _check(llm.ping)
    )
    services = {"mongodb": mongo_res, "neo4j": neo4j_res, "chromadb": chroma_res, "ai": ai_res}
    all_ok = all(s["ok"] for s in services.values())
    return {"status": "ok" if all_ok else "degraded", "services": services}
