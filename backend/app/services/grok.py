"""xAI Grok client (used when AI_PROVIDER=grok).

Grok uses the same API format as OpenAI, so we use the `openai` Python library and just point it
at xAI's address (GROK_BASE_URL). The same code also works with other OpenAI-compatible services,
e.g. Groq: GROK_BASE_URL=https://api.groq.com/openai/v1
"""
import base64
import io
import json
from typing import TypeVar

from fastapi import HTTPException, status
import openai
from openai import AsyncOpenAI
from pydantic import BaseModel, ValidationError
from pypdf import PdfReader

from app.config import settings
from app.services.llm import SYSTEM_PROMPT

T = TypeVar("T", bound=BaseModel)

# Image types Grok vision models accept
IMAGE_TYPES = ("image/jpeg", "image/jpg", "image/png", "image/webp")

_client: AsyncOpenAI | None = None


def get_client() -> AsyncOpenAI:
    """Create the client on first use."""
    global _client
    if not settings.grok_api_key:
        raise RuntimeError("GROK_API_KEY is not set in backend/.env")
    if _client is None:
        _client = AsyncOpenAI(api_key=settings.grok_api_key, base_url=settings.grok_base_url)
    return _client


def _model() -> str:
    if not settings.grok_model:
        raise RuntimeError("GROK_MODEL is not set in backend/.env")
    return settings.grok_model


async def ping() -> str:
    """Checks the API key and model name by looking up the model (uses no tokens)."""
    model = await get_client().models.retrieve(_model())
    return model.id


def _friendly_error(e: Exception) -> str:
    """Turn common API errors into a short message an officer can act on."""
    if isinstance(e, openai.AuthenticationError):
        return "Grok request failed: the API key is invalid. Check GROK_API_KEY in backend/.env."
    if isinstance(e, openai.PermissionDeniedError):
        return "Grok request failed: access denied - your xAI account may have no credits left (console.x.ai → Billing)."
    if isinstance(e, openai.NotFoundError):
        return f"Grok request failed: model '{settings.grok_model}' not found. Copy the exact name from the xAI console."
    if isinstance(e, openai.RateLimitError):
        return "Grok request failed: rate limit or quota reached. Wait a minute (or check your credits) and try again."
    return f"Grok request failed: {str(e)[:300]}"


def _file_to_content(data: bytes, mime: str) -> dict:
    """Turn an evidence file into a message part Grok understands."""
    if mime in IMAGE_TYPES:
        # Images are sent inside the message as base64 text ("data URL")
        url = f"data:{mime};base64,{base64.b64encode(data).decode()}"
        return {"type": "image_url", "image_url": {"url": url, "detail": "high"}}
    if mime == "application/pdf":
        text = "\n".join(page.extract_text() or "" for page in PdfReader(io.BytesIO(data)).pages)
        return {"type": "text", "text": f"EVIDENCE FILE CONTENT (PDF text):\n{text[:100_000]}"}
    if mime.startswith("text/"):
        text = data.decode("utf-8", errors="ignore")
        return {"type": "text", "text": f"EVIDENCE FILE CONTENT:\n{text[:100_000]}"}
    raise HTTPException(
        status.HTTP_400_BAD_REQUEST,
        "With Grok, AI analysis works for JPG/PNG/WEBP images, PDFs and text files. "
        "For audio/video set AI_PROVIDER=gemini in backend/.env.",
    )


async def generate_json(prompt: str, schema: type[T], file: tuple[bytes, str] | None = None) -> T:
    """Ask Grok for JSON matching `schema`, check it with Pydantic, retry once if it's wrong."""
    # We describe the exact JSON shape in the instructions, and "json_object" mode makes
    # the model reply with JSON only.
    system = (
        f"{SYSTEM_PROMPT}\n\nReply with ONE JSON object only (no extra text) that matches this JSON schema:\n"
        f"{json.dumps(schema.model_json_schema())}"
    )
    user_content = [{"type": "text", "text": prompt}]
    if file:
        user_content.append(_file_to_content(*file))
    messages = [{"role": "system", "content": system}, {"role": "user", "content": user_content}]

    for attempt in range(2):
        try:
            response = await get_client().chat.completions.create(
                model=_model(),
                messages=messages,
                response_format={"type": "json_object"},
                temperature=0.2,  # low = more consistent, less creative
            )
        except Exception as e:
            raise HTTPException(status.HTTP_502_BAD_GATEWAY, _friendly_error(e))

        text = response.choices[0].message.content or ""
        try:
            return schema.model_validate_json(text)
        except ValidationError as e:
            # Tell the model what was wrong and let it fix its answer once
            messages += [
                {"role": "assistant", "content": text},
                {"role": "user", "content": f"That JSON does not match the schema: {e}. Reply again with corrected JSON only."},
            ]
    raise HTTPException(status.HTTP_502_BAD_GATEWAY, "Grok returned an answer in the wrong format. Try again.")
