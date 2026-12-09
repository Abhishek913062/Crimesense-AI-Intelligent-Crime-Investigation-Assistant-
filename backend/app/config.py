"""App settings, loaded from backend/.env."""
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

# backend/.env (one folder above this file's folder)
BACKEND_DIR = Path(__file__).resolve().parent.parent
ENV_FILE = BACKEND_DIR / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ENV_FILE, extra="ignore")

    # MongoDB
    mongo_uri: str = "mongodb://localhost:27018"
    mongo_db_name: str = "crimesense"

    # Neo4j
    neo4j_uri: str = "bolt://localhost:7687"
    neo4j_user: str = "neo4j"
    neo4j_password: str = ""

    # Which AI to use: "grok" or "gemini"
    ai_provider: str = "gemini"

    # Grok / xAI (model name always comes from .env)
    grok_api_key: str = ""
    grok_model: str = ""
    grok_base_url: str = "https://api.x.ai/v1"

    # Gemini (model name always comes from .env)
    gemini_api_key: str = ""
    gemini_model: str = ""

    # JWT login tokens
    jwt_secret: str = ""
    jwt_expire_minutes: int = 480  # 8 hours

    # Frontend origin allowed by CORS
    frontend_url: str = "http://localhost:5173"

    # Where uploaded evidence files and the ChromaDB database are saved
    upload_dir: Path = BACKEND_DIR / "data" / "uploads"
    chroma_dir: Path = BACKEND_DIR / "data" / "chroma"
    max_upload_mb: int = 15


settings = Settings()
