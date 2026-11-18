from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    database_url: str
    app_env: Literal["development", "testing", "production"] = "production"

    # --- Session and login security -----------------------------------
    # Absolute session lifetime and inactivity timeout (SRS SEC-5).
    session_absolute_ttl_hours: int = 8
    session_idle_timeout_minutes: int = 20

    # Per-account lockout after repeated failed logins. Admins can unlock.
    login_max_failed_attempts: int = 5
    login_lockout_minutes: int = 15

    # Coarse per-IP limit. Hospital PCs often share one NAT address, so keep
    # this generous; the per-account lockout is the real brute-force defence.
    login_rate_limit_per_ip: str = "30/minute"

    # --- Laboratory ---------------------------------------------------
    # Keep the previous value when a Pathologist corrects a finalized result
    # (medico-legal safety). Set to false for the strict SRS behaviour (BR-8:
    # the old clinical value is overwritten and not retained).
    lab_retain_correction_history: bool = True

    # --- HTTP surface -------------------------------------------------
    cors_allowed_origins: list[str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    ]
    # Interactive API docs are disabled in production unless enabled here.
    enable_api_docs: bool | None = None

    model_config = SettingsConfigDict(
        env_file=PROJECT_ROOT / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )


    @property
    def docs_enabled(self) -> bool:
        if self.enable_api_docs is not None:
            return self.enable_api_docs
        return self.app_env != "production"


settings = Settings()
