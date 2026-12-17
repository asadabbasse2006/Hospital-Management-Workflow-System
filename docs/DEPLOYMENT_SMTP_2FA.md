# HWMS Production Deployment Guide: Same-Origin Docker, Multi-Worker, Redis & 2FA

This guide covers deploying and operating the Hospital Workflow and Management System (HWMS) in production using the same-origin HTTPS Docker stack (`docker-compose.prod.yml`), multiple Uvicorn workers, private Redis-backed rate limiting, PostgreSQL/Neon connectivity, SMTP email delivery, Two-Factor Authentication (2FA), and singleton scheduled maintenance.

> **Important:** Never commit `.env` files, TLS private keys, Redis passwords, SMTP passwords, database URLs, or `OTP_HMAC_SECRET` to version control. Never print secrets in logs or CI output.

---

## 1. Docker Production Architecture

Defined in [`docker-compose.prod.yml`](../docker-compose.prod.yml), [`Dockerfile`](../Dockerfile), and [`deploy/nginx/nginx.conf`](../deploy/nginx/nginx.conf):

- **`nginx` (`nginx:1.27-alpine`):**
  - Only service publishing host ports (`80` -> `301` redirect to HTTPS; `443` -> TLS 1.2/1.3 termination).
  - Assigned static IP `172.28.10.10` on `proxy_net` (`172.28.10.0/24`).
  - Overwrites `X-Real-IP`, `X-Forwarded-For` (`$remote_addr`), and `X-Forwarded-Proto` (`https`) before proxying `/` (both React SPA static routes/assets and `/api/v1/*`) to `http://api:8000` on the same origin.
- **`api` (`hwms-app:latest`, non-root `appuser` UID `10001`):**
  - Multi-stage image compiling `D:\Hospital-Workflow\hwms-frontend-react\hwms-react` (`VITE_API_BASE_URL=/api/v1`) into `/srv/hwms-frontend-react/hwms-react/dist`.
  - **Not exposed publicly** (`expose: ["8000"]` only; no host `ports:`).
  - Runs `--workers ${WEB_CONCURRENCY:-2} --proxy-headers --forwarded-allow-ips=172.28.10.10` (trusting forwarded headers exclusively from the `nginx` container IP).
  - Readiness probe (`/health/ready`) verifies both PostgreSQL (`SELECT current_database()`) and Redis (`limiter._storage.check()`).
- **`redis` (`redis:7-alpine`):**
  - Attached **only** to `redis_net` (`internal: true`) with **no published ports** and no outbound internet route.
  - Password-authenticated (`--requirepass`), ephemeral in-memory storage (`--save "" --appendonly no --maxmemory 128mb --maxmemory-policy volatile-ttl`) dedicated to shared per-IP rate-limit counters.
- **`maintenance` (`hwms-app:latest`, non-root `appuser`):**
  - Runs `python -m scripts.purge_sessions --loop` on `PURGE_INTERVAL_SECONDS` (default `86400`s / 24h).
  - Serialized by PostgreSQL transaction-scoped advisory lock `pg_try_advisory_xact_lock(727002)` so at most one purge runs at a time even across overlapping triggers or replicas.

---

## 2. Worker Count & Database Connection Capacity

`app/db/session.py` uses SQLAlchemy's default `QueuePool` (`pool_size=5`, `max_overflow=10`, `pool_pre_ping=True`, `pool_recycle=300`) — **up to `15` connections per worker process**:

$$\text{Maximum API Database Connections} = \text{workers} \times 15$$

| `WEB_CONCURRENCY` | Base Pool (`workers × 5`) | Burst Ceiling (`workers × 15`) | Peak incl. Maintenance (`+1`) |
| --- | --- | --- | --- |
| `2` (default) | `10` | `30` | `31` |
| `4` | `20` | `60` | `61` |

Do not increase `WEB_CONCURRENCY` or SQLAlchemy pool parameters unless `(WEB_CONCURRENCY × 15) + 5` (headroom for migrations/maintenance/admin queries) fits comfortably within your PostgreSQL / Neon `-pooler` connection limit.

---

## 3. Redis Shared Rate Limiting & Fail-Closed Behavior

- **Shared Per-IP Quota:** All Uvicorn workers share one Redis counter bucket (`key_prefix="hwms"`, `RATE_LIMIT_STORAGE_URI=redis://:${REDIS_PASSWORD}@redis:6379/0`, 2-second socket connect/read timeouts).
- **Observable & Fail-Closed:** `Limiter` runs with `swallow_errors=False` and `in_memory_fallback_enabled=False`. If Redis becomes unreachable:
  1. `/health/ready` logs `rate_limit_storage_unhealthy` and returns `HTTP 503`.
  2. Rate-limited endpoints log `rate_limit_storage_error` (with credentials stripped to `redis://host:port`) and fail closed with `HTTP 503` rather than silently weakening rate limits.
- **PostgreSQL Lockouts Preserved:** Per-account password/2FA lockouts (`users.failed_login_attempts`, `users.locked_until`), OTP attempt limits (`5`), resend cooldowns (`60s`), max resends (`3`), and per-user challenge caps (`6` per `10m`) remain enforced transactionally in PostgreSQL.

---

## 4. Required Environment Variables

| Variable | Recommended Production Value | Notes |
| --- | --- | --- |
| `DATABASE_URL` | `postgresql+psycopg://<app_role>:<secret>@<host>/hospital?sslmode=require` | Least-privilege PostgreSQL role. |
| `APP_ENV` | `production` | Enables `__Host-hospital_session` (`Secure`), HSTS, SPA CSP, and hides `/docs`. |
| `APP_BASE_URL` | `https://hwms.your-hospital.org` | Public HTTPS origin used in email templates. |
| `CORS_ALLOWED_ORIGINS` | `["https://hwms.your-hospital.org"]` | Exact HTTPS origin(s); wildcard `*` is rejected. |
| `WEB_CONCURRENCY` | `2` | Uvicorn worker processes (`1`–`16`). |
| `REDIS_PASSWORD` | 32+ random bytes | Private Redis password used by `docker-compose.prod.yml`. |
| `RATE_LIMIT_STORAGE_URI` | `redis://:${REDIS_PASSWORD}@redis:6379/0` | Set automatically for `api` inside `docker-compose.prod.yml`. |
| `FORWARDED_ALLOW_IPS` | `172.28.10.10` (Compose) or `127.0.0.1` (host Nginx) | Trusted reverse-proxy IP/CIDR only. |
| `OTP_HMAC_SECRET` | 32+ random bytes | Generate via `secrets.token_urlsafe(32)`. |
| `SMTP_HOST` / `SMTP_PORT` | Provider host & `587` (STARTTLS) or `465` (SSL) | Validated at startup. |
| `SMTP_USE_TLS` / `SMTP_USE_SSL` | `true`/`false` (or `false`/`true` on `465`) | Mutually exclusive. |
| `SMTP_USERNAME` / `SMTP_PASSWORD` | Provider SMTP credentials | Paired; `SMTP_PASSWORD` wrapped in `SecretStr`. |
| `SMTP_FROM_EMAIL` / `SMTP_FROM_NAME` | `noreply@your-hospital.org` | Verified sender domain with SPF/DKIM/DMARC. |
| `PURGE_INTERVAL_SECONDS` | `86400` | Interval between scheduled purges in `maintenance` container. |
| `SESSION_RETENTION_DAYS` | `7` | Retention window for expired/revoked `user_sessions`. |
| `CHALLENGE_RETENTION_HOURS` | `24` | Retention window for expired `auth_otp_challenges`. |

### Generating Strong Secrets (PowerShell)
```powershell
# Generate OTP_HMAC_SECRET and REDIS_PASSWORD separately (store only in deployment env)
& "D:\Hospital-Workflow\.venv\Scripts\python.exe" -c "import secrets; print(secrets.token_urlsafe(32))"
& "D:\Hospital-Workflow\.venv\Scripts\python.exe" -c "import secrets; print(secrets.token_urlsafe(32))"
```
> Rotating `OTP_HMAC_SECRET` invalidates open 10-minute OTP challenges (`auth_otp_challenges`), requiring in-flight users to request a new code; existing `user_sessions` cookies are unaffected.

---

## 5. Frontend Same-Origin Build Verification

Authoritative frontend directory: `D:\Hospital-Workflow\hwms-frontend-react\hwms-react` (never use the legacy root `frontend/` folder).

```powershell
Set-Location D:\Hospital-Workflow\hwms-frontend-react\hwms-react
$env:VITE_API_BASE_URL = "/api/v1"
npm ci
npm test
npm run build

# Confirm zero localhost API leaks and confirm "/api/v1" in compiled bundle
Select-String -Path "dist\assets\*.js" -Pattern "127\.0\.0\.1:8000"
Select-String -Path "dist\assets\*.js" -Pattern '"/api/v1"'
```

---

## 6. Database Migration, SMTP Check & Docker Compose Startup

1. **Place TLS certificates** (`fullchain.pem` and `privkey.pem`) in `deploy/nginx/certs` (or set `TLS_CERTS_DIR` to your host certificate directory, mounted `:ro`).
2. **Verify database backup / PITR**, inspect migration SQL, and apply `9c4a2e1d7f10` once approved:
   ```powershell
   Set-Location D:\Hospital-Workflow
   & "D:\Hospital-Workflow\.venv\Scripts\python.exe" -m alembic current
   & "D:\Hospital-Workflow\.venv\Scripts\python.exe" -m alembic upgrade 61bab1192f38:head --sql
   & "D:\Hospital-Workflow\.venv\Scripts\python.exe" -m alembic upgrade head
   & "D:\Hospital-Workflow\.venv\Scripts\python.exe" -m alembic current
   ```
3. **Verify SMTP handshake & designated QA mailbox delivery** (never email real hospital staff during testing):
   ```powershell
   & "D:\Hospital-Workflow\.venv\Scripts\python.exe" scripts\verify_smtp.py
   & "D:\Hospital-Workflow\.venv\Scripts\python.exe" scripts\verify_smtp.py --send-test --to qa-test-mailbox@your-hospital.org
   ```
4. **Validate and start the production Docker Compose stack:**
   ```powershell
   Set-Location D:\Hospital-Workflow
   docker compose -f docker-compose.prod.yml config -q
   docker compose -f docker-compose.prod.yml up -d --build
   docker compose -f docker-compose.prod.yml ps
   ```
5. **Verify health, readiness, and same-origin endpoints over HTTPS:**
   ```powershell
   Invoke-RestMethod -Uri "https://hwms.your-hospital.org/health/live"
   Invoke-RestMethod -Uri "https://hwms.your-hospital.org/health/ready"
   ```

---

## 7. Scheduled Maintenance Details

- **Docker Compose (`maintenance` service):** Automatically runs `python -m scripts.purge_sessions --loop` every `PURGE_INTERVAL_SECONDS` (`86400`s default).
- **Singleton guarantee:** Acquires `pg_try_advisory_xact_lock(727002)` on PostgreSQL; overlapping executions log `maintenance_purge_skipped reason=lock_held` and exit cleanly.
- **Safe structured logs:** Emits only `maintenance_purge_completed purged_sessions=<n> purged_challenges=<m>` or `maintenance_purge_failed error_type=<cls>`.
- **One-shot manual execution (optional):**
  ```powershell
  docker compose -f docker-compose.prod.yml exec api python -m scripts.purge_sessions
  ```

---

## 8. Rollback Considerations

- **Application Rollback (Non-Destructive):** Deploy the previous container tag or set `is_2fa_enabled = false` for affected pilot accounts while keeping `user_security_settings` and `auth_otp_challenges` intact.
- **Schema Rollback (Destructive to 2FA Enrollment Only):** `alembic downgrade 61bab1192f38` drops `auth_otp_challenges` and `user_security_settings` (erasing verified staff emails and 2FA enrollment state). Back up those tables before downgrading.
