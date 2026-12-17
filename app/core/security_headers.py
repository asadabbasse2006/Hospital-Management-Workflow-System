"""Baseline HTTP security headers for every response."""

from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request

from app.core.config import settings

_API_PREFIXES = ("/api/", "/health/")

# Applies to the built SPA (HTML) in production. Bootstrap needs inline styles.
_SPA_CSP = (
    "default-src 'self'; "
    "script-src 'self'; "
    "img-src 'self' data:; "
    "font-src 'self' data:; "
    "style-src 'self' 'unsafe-inline'; "
    "connect-src 'self'; "
    "frame-ancestors 'none'; "
    "base-uri 'self'; "
    "form-action 'self'"
)


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)
        headers = response.headers

        headers.setdefault("X-Content-Type-Options", "nosniff")
        headers.setdefault("X-Frame-Options", "DENY")
        headers.setdefault("Referrer-Policy", "no-referrer")
        headers.setdefault(
            "Permissions-Policy", "camera=(), microphone=(), geolocation=()"
        )

        if request.url.path.startswith(_API_PREFIXES):
            # Clinical data must never be stored by browsers or proxies.
            headers.setdefault("Cache-Control", "no-store")
        elif settings.app_env == "production":
            headers.setdefault("Content-Security-Policy", _SPA_CSP)

        if settings.app_env == "production":
            headers.setdefault(
                "Strict-Transport-Security",
                "max-age=31536000; includeSubDomains",
            )

        return response
