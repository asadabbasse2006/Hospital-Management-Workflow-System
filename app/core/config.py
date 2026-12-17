from pathlib import Path
from typing import Literal

from email_validator import EmailNotValidError, validate_email
from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[2]


def _blank_to_none(value: object) -> object:
    if isinstance(value, str) and not value.strip():
        return None
    return value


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
    # Rate-limit storage backend ("memory://" for single-worker; "redis://..." or
    # "rediss://..." when running multiple workers/instances).
    rate_limit_storage_uri: str = "memory://"
    # Trusted reverse-proxy IP or CIDR subnet for X-Forwarded-For / X-Forwarded-Proto.
    forwarded_allow_ips: str = "127.0.0.1"
    # Uvicorn worker process count for multi-worker deployments (max DB connections = workers * 15).
    web_concurrency: int = Field(default=2, ge=1, le=16)

    # --- SMTP & Email -------------------------------------------------
    smtp_host: str | None = None
    smtp_port: int = Field(default=587, ge=1, le=65535)
    smtp_username: str | None = None
    smtp_password: SecretStr | None = None
    smtp_from_email: str | None = None
    smtp_from_name: str = "Hospital Workflow and Management System"
    smtp_use_tls: bool = True
    smtp_use_ssl: bool = False
    smtp_timeout_seconds: int = Field(default=10, ge=1, le=120)

    # --- Application URL & 2FA / OTP controls -------------------------
    app_base_url: str = "http://localhost:5173"
    otp_expiry_minutes: int = Field(default=10, ge=1, le=60)
    otp_length: int = Field(default=6, ge=6, le=10)
    otp_max_attempts: int = Field(default=5, ge=1, le=20)
    otp_resend_cooldown_seconds: int = Field(default=60, ge=0, le=600)
    otp_max_resends: int = Field(default=3, ge=1, le=10)
    otp_hmac_secret: SecretStr | None = None

    # --- Laboratory ---------------------------------------------------
    # Keep the previous value when a Pathologist corrects a finalized result
    # (medico-legal safety). Set to false for the strict SRS behaviour (BR-8:
    # the old clinical value is overwritten and not retained).
    lab_retain_correction_history: bool = True

    # --- HTTP surface -------------------------------------------------
    cors_allowed_origins: list[str] = [
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:4173",
        "http://127.0.0.1:4173",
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

    @field_validator(
        "smtp_host",
        "smtp_username",
        "smtp_password",
        "smtp_from_email",
        "otp_hmac_secret",
        mode="before",
    )
    @classmethod
    def coerce_blank_strings_to_none(cls, value: object) -> object:
        return _blank_to_none(value)

    @field_validator("smtp_from_name", "app_base_url", "forwarded_allow_ips")
    @classmethod
    def strip_non_empty(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Configuration value cannot be empty.")
        return cleaned

    @field_validator("rate_limit_storage_uri")
    @classmethod
    def validate_rate_limit_uri(cls, value: str) -> str:
        cleaned = value.strip()
        allowed_prefixes = ("memory://", "redis://", "rediss://", "memcached://")
        if not cleaned.startswith(allowed_prefixes):
            raise ValueError(
                "RATE_LIMIT_STORAGE_URI must start with memory://, redis://, rediss://, or memcached://."
            )
        return cleaned

    @field_validator("cors_allowed_origins")
    @classmethod
    def reject_wildcard_cors_with_credentials(cls, origins: list[str]) -> list[str]:
        cleaned = [o.strip() for o in origins if o and o.strip()]
        if "*" in cleaned:
            raise ValueError(
                "Wildcard '*' is not allowed in CORS_ALLOWED_ORIGINS when credentialed cookies are enabled."
            )
        return cleaned

    @model_validator(mode="after")
    def validate_smtp_configuration(self) -> "Settings":
        if self.smtp_use_tls and self.smtp_use_ssl:
            raise ValueError(
                "SMTP_USE_TLS and SMTP_USE_SSL cannot both be enabled at the same time."
            )

        if self.smtp_from_email is not None:
            try:
                normalized = validate_email(
                    self.smtp_from_email,
                    check_deliverability=False,
                ).normalized
                self.smtp_from_email = normalized
            except EmailNotValidError as exc:
                raise ValueError(f"Invalid SMTP_FROM_EMAIL: {exc}") from exc

        has_user = self.smtp_username is not None
        has_pass = self.smtp_password is not None
        if has_user != has_pass:
            raise ValueError(
                "SMTP_USERNAME and SMTP_PASSWORD must both be set when SMTP authentication is enabled."
            )

        if self.smtp_host is not None and self.smtp_from_email is None:
            raise ValueError(
                "SMTP_FROM_EMAIL is required when SMTP_HOST is configured."
            )

        return self

    @property
    def uses_external_rate_limit_storage(self) -> bool:
        return not self.rate_limit_storage_uri.startswith("memory://")

    @property
    def smtp_configured(self) -> bool:
        return bool(self.smtp_host and self.smtp_from_email)

    @property
    def docs_enabled(self) -> bool:
        if self.enable_api_docs is not None:
            return self.enable_api_docs
        return self.app_env != "production"


settings = Settings()
