"""Legal knowledge search (RAG with ChromaDB + the AI)."""
import asyncio
import io
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Response, UploadFile, status
from pydantic import BaseModel, Field
from pypdf import PdfReader

from app.config import settings
from app.db import chroma
from app.deps import get_current_user
from app.models.ai import LegalAnswer
from app.services import llm

router = APIRouter(prefix="/legal", tags=["legal"], dependencies=[Depends(get_current_user)])


class SearchRequest(BaseModel):
    query: str = Field(min_length=3, max_length=1000)
    n_results: int = Field(default=5, ge=1, le=15)


async def retrieve(query: str, n_results: int = 5) -> list[dict]:
    """Search Chroma without blocking the server (Chroma itself is not async)."""
    try:
        return await asyncio.to_thread(chroma.search, query, n_results)
    except Exception as e:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, f"Legal knowledge base unavailable: {e}")


def hits_to_text(hits: list[dict]) -> str:
    return "\n\n".join(f"[{h['section']}] (from {h['doc_title']})\n{h['text']}" for h in hits)


@router.post("/search")
async def search(body: SearchRequest):
    """Meaning-based search: returns the most relevant law sections."""
    return await retrieve(body.query, body.n_results)


@router.post("/ask")
async def ask(body: SearchRequest):
    """RAG: find relevant sections, then let the AI answer using only those sections."""
    hits = await retrieve(body.query, body.n_results)
    prompt = f"""Answer the officer's legal question using ONLY the legal extracts below.
If the extracts do not contain the answer, say so. Mention section numbers.
Remind the officer to verify with the official act where it matters.

LEGAL EXTRACTS:
{hits_to_text(hits)}

QUESTION: {body.query}"""
    answer = await llm.generate_json(prompt, LegalAnswer)
    return {"answer": answer.answer, "cited_sources": answer.cited_sources, "sources": hits}


@router.get("/documents")
async def documents():
    return await asyncio.to_thread(chroma.list_documents)


@router.post("/documents", status_code=status.HTTP_201_CREATED)
async def upload_document(
    file: UploadFile = File(...),
    title: str = Form("", max_length=200),
    user: dict = Depends(get_current_user),
):
    """Add a .txt, .md or .pdf legal document to the knowledge base."""
    data = await file.read()
    if len(data) > settings.max_upload_mb * 1024 * 1024:
        raise HTTPException(status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, f"File is larger than {settings.max_upload_mb} MB")
    suffix = Path(file.filename or "").suffix.lower()
    if suffix == ".pdf":
        reader = PdfReader(io.BytesIO(data))
        text = "\n".join(page.extract_text() or "" for page in reader.pages)
    elif suffix in (".txt", ".md"):
        text = data.decode("utf-8", errors="ignore")
    else:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Only .pdf, .txt or .md files are supported")
    if len(text.strip()) < 50:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Could not read enough text from this file (scanned PDFs are not supported)")

    title = title.strip() or Path(file.filename).stem
    # Markdown with '## ' headings -> one chunk per section; anything else -> fixed-size chunks
    sections = chroma.split_markdown(text) if suffix == ".md" and "\n## " in text else []
    if not sections:
        sections = [(f"{title} - part {i + 1}", c) for i, c in enumerate(chroma.split_text(text))]
    doc_id = await asyncio.to_thread(chroma.add_document, title, file.filename, sections, user["name"])
    return {"doc_id": doc_id, "title": title, "chunks": len(sections)}


@router.delete("/documents/{doc_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_document(doc_id: str):
    if await asyncio.to_thread(chroma.delete_document, doc_id) == 0:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Document not found")
    return Response(status_code=status.HTTP_204_NO_CONTENT)
