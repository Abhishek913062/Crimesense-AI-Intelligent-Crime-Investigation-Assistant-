"""One entry point for all AI calls. The provider is chosen with AI_PROVIDER in .env:

    AI_PROVIDER=grok    -> services/grok.py   (xAI Grok, or any OpenAI-compatible API such as Groq)
    AI_PROVIDER=gemini  -> services/gemini.py (Google Gemini)

Routes only call `generate_json(...)` / `ping()` from here, so switching provider needs no code change.
"""
from typing import TypeVar

from pydantic import BaseModel

from app.config import settings

T = TypeVar("T", bound=BaseModel)

# Shared instruction so every answer stays factual and cautious
SYSTEM_PROMPT = (
    "You are CrimeSense AI, an assistant helping police officers investigate cases. "
    "Be factual and objective. Only use the information you are given; never invent facts. "
    "If something is uncertain, say so clearly. Never identify a person from their appearance; "
    "describe people neutrally and leave naming to the officer. Your output supports, but never "
    "replaces, the judgement of the investigating officer."
)


def _provider():
    # Imported here to avoid a circular import (the providers import SYSTEM_PROMPT from this file)
    from app.services import gemini, grok

    name = settings.ai_provider.strip().lower()
    if name == "grok":
        return grok
    if name == "gemini":
        return gemini
    raise RuntimeError(f"AI_PROVIDER must be 'grok' or 'gemini' (got '{settings.ai_provider}')")


def provider_name() -> str:
    return settings.ai_provider.strip().lower()


def ai_meta() -> dict:
    """Which AI produced a result - saved next to every AI output (provenance / audit)."""
    model = settings.grok_model if provider_name() == "grok" else settings.gemini_model
    return {"provider": provider_name(), "model": model}


async def generate_json(prompt: str, schema: type[T], file: tuple[bytes, str] | None = None) -> T:
    """Ask the AI for an answer shaped exactly like the Pydantic `schema`.

    file = optional (bytes, mime type), e.g. an evidence photo.
    Problems become a 502/400 error with a readable message.
    """
    return await _provider().generate_json(prompt, schema, file)


async def ping() -> str:
    """Checks the API key + model name. Returns e.g. 'grok: grok-4'."""
    return f"{provider_name()}: {await _provider().ping()}"
