import hashlib
import hmac
import secrets
import string

from pwdlib import PasswordHash
from pwdlib.exceptions import UnknownHashError

from app.core.config import settings

password_hasher = PasswordHash.recommended()

DUMMY_PASSWORD_HASH = password_hasher.hash(
    "not-a-real-account-password-for-timing-checks"
)


def hash_password(password: str) -> str:
    """Return a secure password hash."""
    return password_hasher.hash(password)


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        return password_hasher.verify(password, stored_hash)
    except (UnknownHashError, ValueError, TypeError):
        return False


def hash_session_token(token: str) -> str:
    """Return the digest stored in the session table."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _otp_hmac_key() -> bytes:
    if settings.otp_hmac_secret is not None:
        return settings.otp_hmac_secret.get_secret_value().encode("utf-8")
    # Deterministic fallback derived from database_url when OTP_HMAC_SECRET is unset
    # in development/testing so OTPs remain verifiable without hardcoding a literal key.
    return hashlib.sha256(
        f"hwms-otp-hmac:{settings.database_url}".encode("utf-8")
    ).digest()


def generate_numeric_otp(length: int | None = None) -> str:
    """Generate a cryptographically random numeric OTP."""
    otp_len = length or settings.otp_length
    return "".join(secrets.choice(string.digits) for _ in range(otp_len))


def generate_otp_salt() -> str:
    """Generate a random per-challenge salt."""
    return secrets.token_hex(16)


def generate_challenge_id() -> str:
    """Generate an opaque URL-safe challenge identifier."""
    return secrets.token_urlsafe(32)


def hash_otp(otp: str, *, salt: str, purpose: str, user_id: int) -> str:
    """Compute a keyed HMAC-SHA256 digest of an OTP bound to salt, purpose, and user."""
    normalized = otp.strip()
    message = f"{salt}:{purpose}:{user_id}:{normalized}".encode("utf-8")
    return hmac.new(_otp_hmac_key(), message, hashlib.sha256).hexdigest()


def verify_otp_hash(
    otp: str,
    *,
    stored_hash: str,
    salt: str,
    purpose: str,
    user_id: int,
) -> bool:
    """Constant-time verification of a candidate OTP against its stored HMAC digest."""
    if not otp or not stored_hash or not salt:
        return False
    expected = hash_otp(otp, salt=salt, purpose=purpose, user_id=user_id)
    return hmac.compare_digest(expected, stored_hash)


def mask_email(email: str) -> str:
    """Mask an email address for safe UI display (e.g. a***@hospital.org)."""
    local, _, domain = email.partition("@")
    if not domain:
        return "***"
    if len(local) <= 1:
        masked_local = "*"
    elif len(local) == 2:
        masked_local = f"{local[0]}*"
    else:
        masked_local = f"{local[:2]}***"
    return f"{masked_local}@{domain}"
