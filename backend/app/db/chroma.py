"""ChromaDB: the legal knowledge base used for RAG (Retrieval-Augmented Generation).

Simple idea of ChromaDB:
- We cut legal documents into small pieces ("chunks"), e.g. one law section each.
- Chroma turns each chunk into an EMBEDDING: a list of numbers that captures its meaning.
  (It uses a small built-in model, all-MiniLM-L6-v2, downloaded once on first use, ~80 MB.)
- To search, the question is turned into numbers too, and Chroma returns the chunks whose
  numbers are closest - i.e. most similar in MEANING, not just matching words.
- RAG = we give those chunks to Gemini so it answers from real legal text.

Data is saved on disk in backend/data/chroma, so it survives restarts.
ChromaDB's Python API is not async, so routes call these functions with asyncio.to_thread.
"""
import logging
import re
import uuid
from pathlib import Path

import chromadb

from app.config import settings

log = logging.getLogger(__name__)

SEED_DIR = Path(__file__).resolve().parent.parent / "legal_seed"
COLLECTION = "legal_docs"

_client = None


def collection():
    """Open (or create) the legal documents collection."""
    global _client
    if _client is None:
        settings.chroma_dir.mkdir(parents=True, exist_ok=True)
        _client = chromadb.PersistentClient(path=str(settings.chroma_dir))
    # cosine = compare meaning by the angle between embeddings
    return _client.get_or_create_collection(COLLECTION, metadata={"hnsw:space": "cosine"})


def split_markdown(text: str) -> list[tuple[str, str]]:
    """Split a seed file into (section title, text) pairs at every '## ' heading."""
    parts = re.split(r"^## +", text, flags=re.MULTILINE)
    return [(p.split("\n", 1)[0].strip(), p.strip()) for p in parts[1:] if p.strip()]


def split_text(text: str, size: int = 1200, overlap: int = 200) -> list[str]:
    """Split any long text into overlapping chunks of about `size` characters."""
    text = re.sub(r"\s+", " ", text).strip()
    chunks, start = [], 0
    while start < len(text):
        end = min(start + size, len(text))
        if end < len(text):
            # Prefer to cut at the end of a sentence
            cut = text.rfind(". ", start + size // 2, end)
            end = cut + 1 if cut != -1 else end
        chunks.append(text[start:end].strip())
        if end >= len(text):
            break
        start = max(end - overlap, start + 1)
    return [c for c in chunks if c]


def add_document(title: str, source: str, chunks: list[tuple[str, str]], uploaded_by: str = "system") -> str:
    """Store a document's chunks. chunks = [(chunk title, chunk text)]. Returns the doc id."""
    doc_id = uuid.uuid4().hex
    collection().add(
        ids=[f"{doc_id}-{i}" for i in range(len(chunks))],
        documents=[text for _, text in chunks],
        metadatas=[
            {"doc_id": doc_id, "doc_title": title, "section": section, "source": source,
             "chunk": i, "uploaded_by": uploaded_by}
            for i, (section, _) in enumerate(chunks)
        ],
    )
    return doc_id


def seed_if_empty() -> None:
    """On first start, load the built-in legal summaries from app/legal_seed/*.md."""
    if collection().count() > 0:
        return
    for path in sorted(SEED_DIR.glob("*.md")):
        text = path.read_text(encoding="utf-8")
        title = text.split("\n", 1)[0].lstrip("# ").strip()
        add_document(title, path.name, split_markdown(text))
        log.info("Loaded legal document: %s", title)


def search(query: str, n_results: int = 5) -> list[dict]:
    """Find the chunks most similar in meaning to the query."""
    res = collection().query(query_texts=[query], n_results=n_results)
    hits = []
    for text, meta, dist in zip(res["documents"][0], res["metadatas"][0], res["distances"][0]):
        hits.append({
            "doc_id": meta["doc_id"],
            "doc_title": meta["doc_title"],
            "section": meta["section"],
            "text": text,
            "score": round(1 - dist, 3),  # 1 = same meaning, 0 = unrelated
        })
    return hits


def list_documents() -> list[dict]:
    """One entry per document (not per chunk)."""
    metas = collection().get(include=["metadatas"])["metadatas"]
    docs: dict[str, dict] = {}
    for m in metas:
        d = docs.setdefault(m["doc_id"], {
            "doc_id": m["doc_id"], "title": m["doc_title"], "source": m["source"],
            "uploaded_by": m.get("uploaded_by", "system"), "chunks": 0,
        })
        d["chunks"] += 1
    return sorted(docs.values(), key=lambda d: d["title"])


def delete_document(doc_id: str) -> int:
    """Remove all chunks of a document. Returns how many chunks were removed."""
    col = collection()
    ids = col.get(where={"doc_id": doc_id})["ids"]
    if ids:
        col.delete(ids=ids)
    return len(ids)


def ping() -> int:
    """Returns the number of stored chunks (raises if Chroma can't open)."""
    return collection().count()
