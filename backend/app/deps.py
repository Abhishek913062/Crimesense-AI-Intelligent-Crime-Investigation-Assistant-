"""Shared FastAPI dependencies."""
from urllib.parse import unquote

import jwt
from bson import ObjectId
from bson.errors import InvalidId
from fastapi import Depends, Header, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.security import decode_token
from app.db import mongo

# Reads the "Authorization: Bearer <token>" header (also adds the Authorize button in /docs)
bearer = HTTPBearer(auto_error=False)


def parse_object_id(value: str) -> ObjectId:
    """Convert a string id to a MongoDB ObjectId, or 404 if it's not valid."""
    try:
        return ObjectId(value)
    except (InvalidId, TypeError):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")


async def get_current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(bearer),
) -> dict:
    """Protect a route: returns the logged-in user, or 401 if the token is missing/invalid."""
    unauthorized = HTTPException(
        status.HTTP_401_UNAUTHORIZED,
        "Not logged in or session expired",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if creds is None:
        raise unauthorized
    try:
        user_id = ObjectId(decode_token(creds.credentials))
    except (jwt.PyJWTError, InvalidId, TypeError):
        raise unauthorized

    user = await mongo.users.find_one({"_id": user_id})
    if user is None:
        raise unauthorized
    return user


async def change_reason(x_change_reason: str = Header(default="")) -> str:
    """The officer's "why" for a change, sent by the frontend in the X-Change-Reason header
    (URL-encoded so any language works). Saved in the audit trail."""
    return unquote(x_change_reason)[:500]
