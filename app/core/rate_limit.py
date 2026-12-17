import logging
from urllib.parse import urlsplit

from fastapi import Request
from fastapi.responses import JSONResponse
from redis.exceptions import RedisError
from slowapi import Limiter
from slowapi.util import get_remote_address

from app.core.config import settings

logger = logging.getLogger("hospital.ratelimit")


def describe_rate_limit_storage(uri: str) -> str:
    """Return a credential-free summary (scheme://host:port) of the storage URI."""
    parsed = urlsplit(uri or "")
    scheme = parsed.scheme or "unknown"
    if scheme == "memory":
        return "memory://"
    host = parsed.hostname or "localhost"
    port = f":{parsed.port}" if parsed.port else ""
    return f"{scheme}://{host}{port}"


def _storage_options_for_uri(uri: str) -> dict[str, object]:
    if uri.startswith(("redis://", "rediss://")):
        return {
            "socket_connect_timeout": 2,
            "socket_timeout": 2,
        }
    return {}


def build_limiter(storage_uri: str | None = None) -> Limiter:
    """Construct a Limiter that fails closed (never silently weakens limits)."""
    active_uri = storage_uri or settings.rate_limit_storage_uri
    return Limiter(
        key_func=get_remote_address,
        storage_uri=active_uri,
        storage_options=_storage_options_for_uri(active_uri),
        key_prefix="hwms",
        swallow_errors=False,
        in_memory_fallback_enabled=False,
    )


limiter = build_limiter()


def check_rate_limit_storage(active_limiter: Limiter = limiter) -> bool:
    """Verify the rate-limit storage backend is reachable without logging secrets."""
    backend_desc = describe_rate_limit_storage(
        getattr(active_limiter, "_storage_uri", None)
        or settings.rate_limit_storage_uri
    )
    try:
        healthy = bool(active_limiter._storage.check())
    except Exception as exc:
        logger.error(
            "rate_limit_storage_unhealthy backend=%s error_type=%s",
            backend_desc,
            type(exc).__name__,
        )
        return False

    if not healthy:
        logger.error(
            "rate_limit_storage_unhealthy backend=%s reason=check_returned_false",
            backend_desc,
        )
    return healthy


async def rate_limit_storage_exception_handler(
    request: Request,
    exc: RedisError,
) -> JSONResponse:
    """Fail closed with HTTP 503 when Redis rate-limit storage is unreachable."""
    request_id = getattr(request.state, "request_id", None) or "-"
    logger.error(
        "rate_limit_storage_error id=%s method=%s path=%s backend=%s error_type=%s",
        request_id,
        request.method,
        request.url.path,
        describe_rate_limit_storage(settings.rate_limit_storage_uri),
        type(exc).__name__,
    )
    return JSONResponse(
        status_code=503,
        content={
            "detail": "Rate-limiting service temporarily unavailable. Please try again shortly."
        },
    )
