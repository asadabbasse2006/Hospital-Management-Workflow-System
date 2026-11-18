# Hospital Management & Laboratory Workflow System

Backend for a single-hospital outpatient and laboratory workflow: patient
registration, visits and doctor queues, consultations, laboratory ordering and
reporting, pharmacy stock, billing, and role-based access for seven roles
(Admin, Receptionist, Doctor, Lab Assistant, Pathologist, Pharmacy Assistant,
Printing Assistant).

**Stack:** Python, FastAPI, SQLAlchemy 2, Alembic, PostgreSQL.

## Quick start (Docker)

```bash
docker compose up --build        # db + migrations + API on http://localhost:8000
```

API docs are at `/docs` when `APP_ENV` is not `production`.

## Quick start (local Python)

```bash
python -m venv .venv && source .venv/bin/activate     # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cp .env.example .env                                   # then edit DATABASE_URL
alembic upgrade head
uvicorn app.main:app --reload
```

## Configuration

All settings come from environment variables or `.env` (see `.env.example`).
**Never commit or share `.env`.** Use a least-privilege database role for the
application, not the database owner.

| Variable | Default | Purpose |
|---|---|---|
| `DATABASE_URL` | required | SQLAlchemy URL (`postgresql+psycopg://...`) |
| `APP_ENV` | `production` | `development`, `testing`, or `production` |
| `SESSION_ABSOLUTE_TTL_HOURS` | `8` | Maximum session length |
| `SESSION_IDLE_TIMEOUT_MINUTES` | `20` | Inactivity timeout |
| `LOGIN_MAX_FAILED_ATTEMPTS` | `5` | Failed logins before temporary lockout |
| `LOGIN_LOCKOUT_MINUTES` | `15` | Lockout duration (Admin can unlock) |
| `LOGIN_RATE_LIMIT_PER_IP` | `30/minute` | Coarse per-IP login limit |
| `CORS_ALLOWED_ORIGINS` | local dev ports | JSON list of allowed browser origins |
| `ENABLE_API_DOCS` | off in production | Expose `/docs` and `/openapi.json` |

Behind a reverse proxy, set `FORWARDED_ALLOW_IPS` to the proxy address so audit
logs and rate limits record real client IPs.

## Database migrations

```bash
alembic upgrade head                         # apply
alembic revision --autogenerate -m "message" # create (review the result!)
alembic check                                # fails if models and schema differ
```

## Tests

The suite needs a disposable PostgreSQL database whose name contains `test`.

```bash
docker compose --profile test up -d db_test
export TEST_DATABASE_URL=postgresql+psycopg://hospital:hospital_test@localhost:5433/hospital_test
export DATABASE_URL=$TEST_DATABASE_URL
alembic upgrade head
pytest
```

## Laboratory workflow

An order holds one or more tests; each test is an *item* with its own fee,
estimated turnaround time and department (copied onto the item when ordered).

```
Doctor orders ─▶ Lab Assistant collects ONE sample for several tests
   ─▶ Lab Assistant enters complete results per test
   ─▶ Pathologist verifies (or sends a test back for re-verification)
   ─▶ Pathologist finalizes the whole order ─▶ report (RPT-YYYY-NNNNN)
   ─▶ Doctor reviews, comments, may request a correction
   ─▶ Pathologist corrects (overwrites) or rejects the request
```

Rules enforced by the backend: Lab Assistants only see and act on their own
department; results are visible to the ordering Doctor (after finalization)
and Pathologists only; a report must be 100% complete before finalization;
fee changes never alter existing orders.

Set `LAB_RETAIN_CORRECTION_HISTORY=false` for the strict SRS behaviour where a
corrected value is overwritten without keeping the old one (default: kept,
visible to Pathologists only, never written to the audit log).

Seed the demo catalog (departments, fees, turnaround times): `python -m app.db.seed_laboratory`

## Security overview

- Server-side sessions (hashed tokens), HttpOnly cookie, CSRF token on every
  state-changing request, argon2 password hashing.
- Absolute and inactivity session timeouts; per-account lockout after repeated
  failed logins; generic login errors.
- Role checks are enforced in the backend on every route.
- Append-only, hash-chained audit log (`/api/v1/audit-logs`, Admin only) covering
  logins, lockouts, denied access, and user management. The database blocks
  UPDATE/DELETE/TRUNCATE on it, and `/api/v1/audit-logs/verify` detects tampering.
- Security headers on all responses; `Cache-Control: no-store` on API responses.

## Maintenance scripts

```bash
python -m scripts.purge_sessions     # remove old expired/revoked sessions (run daily)
python -m scripts.export_openapi     # write openapi.json for client generation
```
