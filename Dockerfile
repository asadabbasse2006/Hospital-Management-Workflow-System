# Stage 1: Build the production React SPA from the authoritative frontend directory
FROM node:22-alpine AS frontend-build

WORKDIR /frontend

COPY hwms-frontend-react/hwms-react/package.json hwms-frontend-react/hwms-react/package-lock.json ./
RUN npm ci --fetch-retries=5 --fetch-retry-mintimeout=20000 --fetch-retry-maxtimeout=120000

COPY hwms-frontend-react/hwms-react/ ./

# Same-origin API path served behind one HTTPS domain.
ARG VITE_API_BASE_URL=/api/v1
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}

RUN npm run build


# Stage 2: Production FastAPI runtime
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DEFAULT_TIMEOUT=100

WORKDIR /srv

COPY requirements.txt .
RUN pip install --retries 5 --timeout 100 -r requirements.txt

COPY alembic.ini .
COPY migrations ./migrations
COPY app ./app
COPY scripts ./scripts
COPY --from=frontend-build /frontend/dist ./hwms-frontend-react/hwms-react/dist

# Run as a non-root user.
RUN useradd --create-home --uid 10001 appuser
USER appuser

EXPOSE 8000

# Trust X-Forwarded-* only from the reverse proxy IP/CIDR (never '*' on untrusted networks).
ENV FORWARDED_ALLOW_IPS=127.0.0.1 \
    WEB_CONCURRENCY=2

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD ["python", "-c", "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health/live', timeout=3)"]

CMD ["sh", "-c", "exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --workers \"${WEB_CONCURRENCY:-2}\" --proxy-headers --forwarded-allow-ips=\"${FORWARDED_ALLOW_IPS}\""]
