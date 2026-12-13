from pathlib import Path
from typing import Literal

from pydantic import Field, SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[2]
ENV_FILE = ROOT.parent / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ENV_FILE, extra="ignore")
    anthropic_api_key: SecretStr = SecretStr("")
    anthropic_model: str = "claude-sonnet-5-5"
    tmdb_read_token: SecretStr = SecretStr("")
    serper_api_key: SecretStr = SecretStr("")
    openrouter_api_key: SecretStr = SecretStr("")
    routing_backend: Literal["jev", "claude"] = "jev"
    jev_model: str = "typesafe/jev-1.14"
    jev_confidence_threshold: float = Field(0.85, ge=0.5, le=1)
    embedding_backend: Literal["openrouter", "local"] = "openrouter"
    openrouter_embedding_model: str = "google/gemini-embedding-2"
    embedding_dimensions: int = Field(768, ge=128, le=3072)
    max_images_per_show: int = Field(20, ge=0, le=100)
    enable_jikan: bool = False
    mongo_uri: SecretStr = SecretStr("mongodb://127.0.0.1:27027")
    mongo_db: str = "planet_nostalgia"
    qdrant_url: str = "http://127.0.0.1:6333"
    qdrant_grpc_url: str = "http://127.0.0.1:6334"
    embedding_model: str = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
    agent_mode: Literal["catalog", "live"] = "catalog"
    api_host: str = "127.0.0.1"
    api_port: int = 8010
    public_origin: str = "http://127.0.0.1:5173"
    run_timeout_seconds: int = Field(120, ge=5, le=600)
    provider_timeout_seconds: float = Field(12, gt=0, le=60)
    max_tool_calls: int = Field(6, ge=1, le=12)
    max_search_calls: int = Field(3, ge=1, le=10)
    max_vision_calls: int = Field(3, ge=1, le=10)
    runtime_dir: Path = ROOT / ".runtime"
    model_dir: Path = ROOT / ".models"

    def configured(self) -> dict[str, bool]:
        return {
            "anthropic": bool(self.anthropic_api_key.get_secret_value()),
            "tmdb": bool(self.tmdb_read_token.get_secret_value()),
            "serper": bool(self.serper_api_key.get_secret_value()),
            "openrouter": bool(self.openrouter_api_key.get_secret_value()),
            "jikan": self.enable_jikan,
        }
