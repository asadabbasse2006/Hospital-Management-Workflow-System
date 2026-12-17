from datetime import datetime
from typing import Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    SecretStr,
    field_validator,
)


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: str = Field(min_length=3, max_length=100)
    password: SecretStr = Field(min_length=1, max_length=128)

    @field_validator("username")
    @classmethod
    def normalize_username(cls, value: str) -> str:
        return value.strip().lower()


class UserPublic(BaseModel):
    id: int
    username: str
    full_name: str
    role: str
    department_id: int | None


class LoginResponse(BaseModel):
    requires_2fa: Literal[False] = False
    user: UserPublic
    csrf_token: str


class TwoFactorChallengeResponse(BaseModel):
    requires_2fa: Literal[True] = True
    challenge_id: str
    method: Literal["email"] = "email"
    masked_destination: str
    expires_in_seconds: int
    resend_cooldown_seconds: int
    resends_remaining: int


class Verify2FARequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    challenge_id: str = Field(min_length=16, max_length=128)
    otp: str = Field(min_length=4, max_length=16)
    username: str | None = Field(default=None, min_length=3, max_length=100)

    @field_validator("challenge_id", "otp")
    @classmethod
    def strip_value(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Value cannot be blank.")
        return cleaned

    @field_validator("username")
    @classmethod
    def normalize_username(cls, value: str | None) -> str | None:
        if value is None:
            return None
        return value.strip().lower()


class Resend2FARequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    challenge_id: str = Field(min_length=16, max_length=128)

    @field_validator("challenge_id")
    @classmethod
    def strip_challenge_id(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Challenge ID cannot be blank.")
        return cleaned


class Resend2FAResponse(BaseModel):
    challenge_id: str
    method: Literal["email"] = "email"
    masked_destination: str
    expires_in_seconds: int
    resend_cooldown_seconds: int
    resends_remaining: int
    message: str


class TwoFactorStatusResponse(BaseModel):
    is_2fa_enabled: bool
    method: Literal["email", "totp"]
    email: str | None
    email_verified: bool
    pending_email: str | None
    two_factor_enabled_at: datetime | None


class EmailVerificationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    email: EmailStr
    current_password: SecretStr = Field(min_length=1, max_length=128)

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return str(value).strip().lower()


class EmailVerificationChallengeResponse(BaseModel):
    challenge_id: str
    masked_destination: str
    expires_in_seconds: int
    resend_cooldown_seconds: int
    message: str


class VerifyEmailRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    challenge_id: str = Field(min_length=16, max_length=128)
    otp: str = Field(min_length=4, max_length=16)

    @field_validator("challenge_id", "otp")
    @classmethod
    def strip_value(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Value cannot be blank.")
        return cleaned


class Enable2FARequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    current_password: SecretStr = Field(min_length=1, max_length=128)
    method: Literal["email"] = "email"


class Disable2FARequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    current_password: SecretStr = Field(min_length=1, max_length=128)


class CSRFResponse(BaseModel):
    csrf_token: str
