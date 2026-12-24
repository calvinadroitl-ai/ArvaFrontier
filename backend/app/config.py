from pathlib import Path
import secrets
import os
from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    database_url: str = ""
    pghost: str = "localhost"
    pgport: int = 5432
    pgdatabase: str = "kebun_harmoni"
    pguser: str = "postgres"
    pgpassword: str = ""
    upload_dir: str = "uploads"
    private_upload_dir: str = "private_uploads"
    cors_origins: str = "http://localhost:8000,http://127.0.0.1:8000"

    # Security & Admin configuration
    session_secret: str = Field(default_factory=lambda: secrets.token_urlsafe(32))
    session_ttl_seconds: int = 12 * 60 * 60
    admin_email: str = ""
    admin_passcode: str = ""

    # Optional outbound notifications (WhatsApp / Webhook / SMTP)
    whatsapp_webhook_url: str = ""
    webhook_url: str = ""
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    smtp_from: str = ""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def effective_session_secret(self) -> str:
        val = (self.session_secret or "").strip()
        if val:
            return val
        # Fallback ephemeral key if .env provided SESSION_SECRET=
        if not hasattr(self, "_runtime_secret"):
            object.__setattr__(self, "_runtime_secret", secrets.token_urlsafe(32))
        return getattr(self, "_runtime_secret")

    @property
    def upload_path(self) -> Path:
        if os.getenv("VERCEL"):
            resolved = Path("/tmp/arva-uploads")
            resolved.mkdir(parents=True, exist_ok=True)
            return resolved
        base = Path(__file__).resolve().parent.parent
        resolved = (base / self.upload_dir).resolve()
        resolved.mkdir(parents=True, exist_ok=True)
        return resolved

    @property
    def private_upload_path(self) -> Path:
        if os.getenv("VERCEL"):
            resolved = Path("/tmp/arva-private-uploads")
            resolved.mkdir(parents=True, exist_ok=True)
            return resolved
        base = Path(__file__).resolve().parent.parent
        resolved = (base / self.private_upload_dir).resolve()
        resolved.mkdir(parents=True, exist_ok=True)
        return resolved

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
