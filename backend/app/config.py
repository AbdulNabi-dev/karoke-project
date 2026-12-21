from __future__ import annotations

import secrets
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BACKEND_DIR.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="SYNCKARAOKE_",
        env_file=BACKEND_DIR / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    host: str = "0.0.0.0"
    port: int = 8000
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    storage_dir: Path = PROJECT_ROOT / "storage"

    frontend_port: int = 3000
    lan_ip_override: str = ""
    host_token: str = ""

    @property
    def resolved_storage_dir(self) -> Path:
        p = Path(self.storage_dir)
        if not p.is_absolute():
            p = (BACKEND_DIR / p).resolve()
        return p

    @property
    def db_path(self) -> Path:
        return self.resolved_storage_dir / "db" / "synckaraoke.sqlite"

    @property
    def originals_dir(self) -> Path:
        return self.resolved_storage_dir / "originals"

    @property
    def waveforms_dir(self) -> Path:
        return self.resolved_storage_dir / "waveforms"

    @property
    def tmp_dir(self) -> Path:
        return self.resolved_storage_dir / "tmp"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    def ensure_directories(self) -> None:
        for d in (
            self.db_path.parent,
            self.originals_dir,
            self.waveforms_dir,
            self.tmp_dir,
        ):
            d.mkdir(parents=True, exist_ok=True)


settings = Settings()
if not settings.host_token:
    settings.host_token = secrets.token_urlsafe(24)
