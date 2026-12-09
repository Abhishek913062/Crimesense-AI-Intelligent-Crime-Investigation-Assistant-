"""Register, login and 'who am I'."""
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from pymongo.errors import DuplicateKeyError

from app.core.security import create_token, hash_password, verify_password
from app.db import mongo
from app.deps import get_current_user
from app.models.user import LoginRequest, RegisterRequest, TokenResponse, UserOut, user_out

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
async def register(body: RegisterRequest):
    doc = {
        "name": body.name.strip(),
        "email": body.email.lower(),
        "password_hash": hash_password(body.password),
        "badge_number": body.badge_number.strip(),
        "created_at": datetime.now(timezone.utc),
    }
    try:
        result = await mongo.users.insert_one(doc)
    except DuplicateKeyError:
        raise HTTPException(status.HTTP_409_CONFLICT, "An account with this email already exists")

    doc["_id"] = result.inserted_id
    # Log the new user in straight away
    return TokenResponse(access_token=create_token(str(doc["_id"])), user=user_out(doc))


@router.post("/login", response_model=TokenResponse)
async def login(body: LoginRequest):
    user = await mongo.users.find_one({"email": body.email.lower()})
    # Same message for "no such user" and "wrong password" (don't reveal which)
    if user is None or not verify_password(body.password, user["password_hash"]):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
    return TokenResponse(access_token=create_token(str(user["_id"])), user=user_out(user))


@router.get("/me", response_model=UserOut)
async def me(user: dict = Depends(get_current_user)):
    return user_out(user)
