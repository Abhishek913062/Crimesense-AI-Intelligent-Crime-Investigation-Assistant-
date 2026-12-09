"""Password hashing (bcrypt) and login tokens (JWT)."""
from datetime import datetime, timedelta, timezone

import bcrypt
import jwt

from app.config import settings

ALGORITHM = "HS256"


def hash_password(password: str) -> str:
    """Turn a plain password into a one-way bcrypt hash for storing."""
    return bcrypt.hashpw(password.encode(), bcrypt.gensalt()).decode()


def verify_password(password: str, hashed: str) -> bool:
    """Check a typed password against the stored hash."""
    return bcrypt.checkpw(password.encode(), hashed.encode())


def _secret() -> str:
    if not settings.jwt_secret:
        raise RuntimeError("JWT_SECRET is not set in backend/.env")
    return settings.jwt_secret


def create_token(user_id: str) -> str:
    """Create a signed token that says 'this is user X' and expires later."""
    expires = datetime.now(timezone.utc) + timedelta(minutes=settings.jwt_expire_minutes)
    payload = {"sub": user_id, "exp": expires}
    return jwt.encode(payload, _secret(), algorithm=ALGORITHM)


def decode_token(token: str) -> str:
    """Return the user id inside a token. Raises jwt.PyJWTError if invalid/expired."""
    payload = jwt.decode(token, _secret(), algorithms=[ALGORITHM])
    return payload["sub"]
