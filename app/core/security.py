import os
import hashlib
import hmac
from base64 import urlsafe_b64encode, urlsafe_b64decode

"""Security utilities for the Hospital Workflow backend.

- Password hashing using PBKDF2-HMAC-SHA256 (standard library only).
- verify_password to compare a plaintext password with the stored hash.
- hash_session_token creates an HMAC-SHA256 digest of the raw session token
  using the application secret key (settings.SECRET_KEY).
"""

# ----------------------------------------------------------------------
# Password hashing (PBKDF2-HMAC-SHA256)
# ----------------------------------------------------------------------
_PBKDF2_ITERATIONS = 200_000
_SALT_SIZE = 16  # 128-bit salt


def _derive_key(password: str, salt: bytes) -> bytes:
    """Derive a key from *password* and *salt* using PBKDF2‑HMAC‑SHA256.
    Returns the raw bytes of the derived key.
    """
    return hashlib.pbkdf2_hmac(
        "sha256",
        password.encode("utf-8"),
        salt,
        _PBKDF2_ITERATIONS,
    )


def get_password_hash(password: str) -> str:
    """Return a salted hash string suitable for storage.
    The format is ``salt$hash`` where both parts are URL‑safe base64 strings.
    """
    salt = os.urandom(_SALT_SIZE)
    key = _derive_key(password, salt)
    b64_salt = urlsafe_b64encode(salt).rstrip(b"=").decode("ascii")
    b64_key = urlsafe_b64encode(key).rstrip(b"=").decode("ascii")
    return f"{b64_salt}${b64_key}"


def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a plaintext password against the stored ``salt$hash`` string.
    """
    try:
        b64_salt, b64_key = hashed_password.split("$")
    except ValueError:
        return False
    pad = lambda s: s + "=" * (-len(s) % 4)
    salt = urlsafe_b64decode(pad(b64_salt))
    expected_key = urlsafe_b64decode(pad(b64_key))
    derived_key = _derive_key(plain_password, salt)
    return hmac.compare_digest(derived_key, expected_key)

# ----------------------------------------------------------------------
# Session token hashing (HMAC‑SHA256)
# ----------------------------------------------------------------------
def _get_secret_key() -> bytes:
    """Lazy import of the application secret key to avoid circular imports.
    """
    from app.core.config import settings
    return settings.SECRET_KEY.encode("utf-8")


def hash_session_token(raw_token: str) -> str:
    """Return an HMAC‑SHA256 hex digest of *raw_token*.
    The raw token is sent to the client as an HttpOnly cookie; only the hash
    is stored in the ``UserSession`` table for security.
    """
    secret = _get_secret_key()
    return hmac.new(secret, raw_token.encode("utf-8"), hashlib.sha256).hexdigest()
