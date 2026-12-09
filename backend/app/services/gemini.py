"""Gemini client (used when AI_PROVIDER=gemini). The model name is read from .env (GEMINI_MODEL)."""
import asyncio
from typing import TypeVar

from fastapi import HTTPException, status
from google import genai
from google.genai import errors, types
from pydantic import BaseModel

from app.config import settings
from app.services.llm import SYSTEM_PROMPT

T = TypeVar("T", bound=BaseModel)

# File types Gemini can look at directly
FILE_TYPES = ("image/", "video/", "audio/", "application/pdf", "text/")

RETRY_WAITS = [3, 8, 20]  # seconds to wait before each retry when Gemini is busy

_client: genai.Client | None = None


def get_client() -> genai.Client:
    """Create the Gemini client on first use."""
    global _client
    if not settings.gemini_api_key:
        raise RuntimeError("GEMINI_API_KEY is not set in backend/.env")
    if _client is None:
        _client = genai.Client(api_key=settings.gemini_api_key)
    return _client


def _model() -> str:
    if not settings.gemini_model:
        raise RuntimeError("GEMINI_MODEL is not set in backend/.env")
    return settings.gemini_model


async def ping() -> str:
    """Checks the API key and model name by looking up the model (uses no tokens)."""
    model = await get_client().aio.models.get(model=_model())
    return model.name


async def generate_json(prompt: str, schema: type[T], file: tuple[bytes, str] | None = None) -> T:
    """Ask Gemini for an answer shaped exactly like the Pydantic `schema`."""
    contents: list = [prompt]
    if file:
        data, mime = file
        if not mime.startswith(FILE_TYPES):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, "AI can only analyse images, PDFs, text, audio or video files")
        contents.insert(0, types.Part.from_bytes(data=data, mime_type=mime))
    config = types.GenerateContentConfig(
        system_instruction=SYSTEM_PROMPT,
        response_mime_type="application/json",
        response_schema=schema,
        temperature=0.2,  # low = more consistent, less creative
    )
    # "Busy" (503) and "too many requests" (429) are usually temporary: wait and try again
    for wait in RETRY_WAITS + [None]:
        try:
            response = await get_client().aio.models.generate_content(model=_model(), contents=contents, config=config)
            break
        except errors.APIError as e:
            if e.code in (429, 500, 503) and wait is not None:
                await asyncio.sleep(wait)
                continue
            raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"Gemini request failed: {e}")
        except Exception as e:
            raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"Gemini request failed: {e}")

    if response.parsed is None:
        # Fallback: validate the raw text ourselves
        try:
            return schema.model_validate_json(response.text or "")
        except Exception:
            raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Gemini returned an unreadable answer. Try again.")
    return response.parsed
