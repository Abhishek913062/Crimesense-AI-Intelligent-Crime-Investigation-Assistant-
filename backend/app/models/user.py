"""User request/response shapes."""
from pydantic import BaseModel, EmailStr, Field


class RegisterRequest(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    # bcrypt only uses the first 72 bytes, so cap the length
    password: str = Field(min_length=8, max_length=64)
    badge_number: str = Field(min_length=1, max_length=30)


class LoginRequest(BaseModel):
    email: EmailStr
    password: str


class UserOut(BaseModel):
    id: str
    name: str
    email: str
    badge_number: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


def user_out(doc: dict) -> UserOut:
    """Convert a MongoDB user document to the public shape (no password hash!)."""
    return UserOut(
        id=str(doc["_id"]),
        name=doc["name"],
        email=doc["email"],
        badge_number=doc["badge_number"],
    )
