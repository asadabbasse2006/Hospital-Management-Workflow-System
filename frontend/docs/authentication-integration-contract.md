# Authentication & Authorization Integration Contract

**Status:** Audit document — Phase 3, Batch 1. No implementation performed.
**Scope:** Verified against backend source only. Every claim cites the file
that proves it. Sections marked **[Verified]**, **[Inferred]**,
**[Missing]**, or **[Unresolved]**.

Backend base path for all API routes: `/api/v1` (routers mounted in
`app/main.py` lines 70–104). The auth router itself is prefixed `/auth`
(`app/modules/auth/router.py:36`).

---

## 1. Authentication endpoint inventory

| Method | URL | Auth | CSRF | Purpose | Evidence |
|---|---|---|---|---|---|
| POST | `/api/v1/auth/login` | None | **No** | Verify credentials, create session, set cookie | `app/modules/auth/router.py:39` |
| GET | `/api/v1/auth/me` | Session cookie | No (GET) | Return current `UserPublic` | `router.py:153` |
| GET | `/api/v1/auth/csrf` | Session cookie | No (GET) | Return the session's CSRF token | `router.py:161` |
| POST | `/api/v1/auth/logout` | Session cookie | **Yes** | Revoke session, clear cookie | `router.py:172` |

**[Missing]** No refresh-token, session-list, password-change, or
"validate session" endpoint exists beyond the four above. `GET /auth/me`
is the session-validation endpoint.

### 1.1 `POST /api/v1/auth/login`

- **Rate limit:** `settings.login_rate_limit_per_ip` = `"30/minute"` per IP
  (`app/core/config.py:24`, `app/core/rate_limit.py`, decorator at
  `router.py:40`).
- **Request** (`LoginRequest`, `app/modules/auth/schemas.py:4`):
  ```json
  { "username": "admin", "password": "correct-horse-battery" }
  ```
  - `username`: string, 3–100 chars, trimmed + lowercased server-side
    (`schemas.py:10–13`). `extra="forbid"` → unknown fields → 422.
  - `password`: string, 1–128 chars.
- **Response 200** (`LoginResponse`, `schemas.py:24`):
  ```json
  {
    "user": {
      "id": 1,
      "username": "admin",
      "full_name": "Hospital Administrator",
      "role": "Admin",
      "department_id": null
    },
    "csrf_token": "<random-token-url-safe-43-chars>"
  }
  ```
  Fictional values only. `csrf_token` = `secrets.token_urlsafe(32)`
  (`router.py:103`).
- **Cookie set:** `hospital_session` (see §3).
- **Errors:**
  - `401 {"detail": "Invalid username or password."}` — **identical** for
    unknown user, wrong password, locked account, and inactive account
    (`router.py:60–100`). Anti-enumeration by design.
  - `422` FastAPI validation (`extra="forbid"`, length rules).
  - `429` rate limit (slowapi; exact body **[Inferred]** — default slowapi
    handler, not customized in `app/main.py:89–92`).
  - `500 {"detail": "Unable to establish a session."}` on DB failure.
- **Side effects:** creates `UserSession` row (`token_hash` = SHA-256 of raw
  token, `csrf_token`, `expires_at`, `last_seen_at`, `client_type="web"`,
  `ip_address`, `user_agent` — `router.py:106–117`); audit-logs the attempt;
  resets `failed_login_attempts`/`locked_until` on success
  (`app/modules/auth/service.py:101–120`).

### 1.2 `GET /api/v1/auth/me`

- Requires valid session cookie → `get_current_user`
  (`app/modules/auth/dependencies.py:43`).
- **Response 200:** `UserPublic` (§5). No body params.
- **Errors:** `401 {"detail": "Authentication required."}` (no cookie) or
  `401 {"detail": "Session is invalid or expired."}` (bad/revoked/expired
  token, inactive user) or `401 {"detail": "Session expired due to
  inactivity."}` (idle timeout, §4).

### 1.3 `GET /api/v1/auth/csrf`

- Requires valid session. Returns `{"csrf_token": "<session token>"}` read
  from the session row (`router.py:161–169`, `request.state.auth_session`
  set by `get_current_user` at `dependencies.py:118`).
- Same 401 modes as `/me`.

### 1.4 `POST /api/v1/auth/logout`

- Requires session **and** `X-CSRF-Token` header matching the session's
  `csrf_token` (`dependencies=[require_csrf]` at `router.py:176`).
- **Response 200:** `{"status": "logged_out"}` (plain dict, not a schema).
- Sets `session_record.revoked_at = now` (`router.py:183`) → session
  immediately invalid; audit-logs `LOGOUT`.
- **Deletes** the session cookie (`router.py:202–208`).
- Errors: `401` (no/invalid session), `403 {"detail": "Missing or invalid
  CSRF token."}` (`dependencies.py:157–180`), `500` on DB failure.

---

## 2. Session & CSRF behavior

### Session cookie **[Verified]** (`dependencies.py:23–30`, `router.py:131–139`)

| Property | Development (`app_env != "production"`) | Production |
|---|---|---|
| Name | `hospital_session` | `__Host-hospital_session` |
| `HttpOnly` | `true` | `true` |
| `Secure` | `false` | `true` |
| `SameSite` | `lax` | `lax` |
| `Path` | `/` | `/` |
| `Max-Age` | `SESSION_TTL_SECONDS` = 8 h = 28 800 s | same |

- Server-side storage: `user_sessions` table (`app/db/models.py:347`).
  Only the **SHA-256 digest** of the cookie token is stored
  (`app/modules/auth/security.py:25–27`) — raw token never persisted.
- **Absolute expiry:** `expires_at = now + 8h` set once at login
  (`config.py:15`, `router.py:104`). **No sliding renewal** of `expires_at`.
- **Idle timeout:** if `now - last_seen_at > 20 min`
  (`config.py:16`), the session is revoked and the request fails with 401
  "Session expired due to inactivity." (`dependencies.py:96–110`).
  `last_seen_at` is refreshed at most once per 60 s
  (`dependencies.py:21`, `112–115`).
- **Revocation:** `revoked_at` set on logout; expired/revoked/inactive-user
  sessions all rejected by the `WHERE` clause (`dependencies.py:62–72`).
  Deactivating a user kills their sessions on next request
  (`User.is_active.is_(True)` filter).
- **No endpoint** exists to list or revoke other sessions; no token
  rotation on use. Each login creates a **new** session row and token —
  old sessions stay valid until expiry/logout **[Verified]**.

### CSRF **[Verified]**

- Token: `secrets.token_urlsafe(32)` generated **at login**, stored on the
  `user_sessions` row (`router.py:103,110`), returned in the login response
  and via `GET /auth/csrf`.
- **Header name:** `X-CSRF-Token` (`dependencies.py:159–162`; also in CORS
  `allow_headers`, `app/main.py:64`). Comparison via `hmac.compare_digest`
  → timing-safe.
- **Which requests require it:** every mutation that declares
  `Depends(require_csrf)`. Verified: **all** POST/PATCH/PUT/DELETE endpoints
  in module routers declare it (patients, appointments, consultations,
  laboratory, billing, pharmacy/*, users, departments, doctors, visits via
  service-level checks where applicable — see §7). `GET`/`HEAD` never need
  it (safe methods skipped by the frontend interceptor too).
- **Login does NOT require CSRF** — correct, since no session/cookie exists
  yet (`router.py:39–46` has no `require_csrf`).
- **Logout DOES require CSRF** (`router.py:176`).
- **Rotation:** none within a session — the token is stable for the life of
  the session; a new login issues a new token **[Verified]**.
- Failure: `403 {"detail": "Missing or invalid CSRF token."}`
  (`dependencies.py:177–180`).

---

## 3. User response schema (`UserPublic`, auth)

`app/modules/auth/schemas.py:16–21` — the shape returned by `/auth/login`,
`/auth/me`, and embedded in `LoginResponse.user`:

```json
{
  "id": 1,
  "username": "admin",
  "full_name": "Hospital Administrator",
  "role": "Admin",
  "department_id": null
}
```

- `id`: int (DB PK). `username`: normalized lowercase. `full_name`: display
  name. `role`: **role name string** (see §6), not an id. `department_id`:
  int or `null`.
- **Not exposed:** `password_hash`, `is_active`, `role_id`, lockout fields,
  session tokens, `created_at`. Verified — the schema has exactly 5 fields.
- **Display-safe:** all five fields are safe for UI. Caveat: only
  `department_id` is returned — **no department name** — and the
  departments endpoint is Admin-only (§7), so non-admin users cannot resolve
  a department name **[Unresolved gap]**.
- A richer `UserPublic` exists in `app/modules/users/schemas.py:68–78`
  (`role_id`, `is_active`, `created_at`) but is **Admin-only** via
  `/api/v1/users`.

---

## 4. Roles

Exact role-name strings (`app/modules/auth/dependencies.py:32–40`,
`ALL_ROLES`; stored in `roles` table, `app/db/models.py:25`):

`Admin`, `Receptionist`, `Doctor`, `Lab Assistant`, `Pathologist`,
`Pharmacy Assistant`, `Printing Assistant`

- Enforcement: `require_roles(*names)` dependency → 403
  `{"detail": "You do not have permission to perform this action."}` +
  audit `PERMISSION_DENIED` (`dependencies.py:123–154`).
- Role list is also fetchable at `GET /api/v1/users/roles` — **Admin only**
  (`app/modules/users/router.py:63–71`).

---

## 5. Authorization matrix (verified endpoint-level rules)

Router-level `dependencies=[Depends(get_current_user)]` means "any
authenticated session" unless a `require_roles` narrows it. "+CSRF" =
`require_csrf` on the mutation. Service-layer scoping noted where verified.

| Module / endpoint group | Admin | Receptionist | Doctor | Lab Assistant | Pathologist | Pharmacy Asst | Printing Asst | Evidence |
|---|---|---|---|---|---|---|---|---|
| `POST /auth/login` | public | public | public | public | public | public | public | `auth/router.py:39` |
| `GET /auth/me`, `GET /auth/csrf` | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | `router.py:153,161` |
| `POST /auth/logout` | self +CSRF | self +CSRF | self +CSRF | self +CSRF | self +CSRF | self +CSRF | self +CSRF | `router.py:172` |
| `/users/*` (list, create, get, patch, status, unlock, roles) | ✓ (+CSRF on mutations) | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | `users/router.py:21–29` |
| `/departments/*` | ✓ (+CSRF) | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | `departments/router.py:21–29` |
| `/doctors` GET list | ✓ | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ | `doctors/router.py:30–33` |
| `/doctors/{id}` GET, `/fee` PATCH | ✓ (+CSRF on patch) | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | `doctors/router.py:49–70` |
| `/audit-logs`, `/audit-logs/verify` | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | `audit/router.py:15` |
| `/dashboard/admin` | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | `dashboard/router.py:50` |
| `/dashboard/receptionist` | ✗ | ✓ | ✗ | ✗ | ✗ | ✗ | ✗ | `router.py:58` |
| `/dashboard/doctor` | ✗ | ✗ | ✓ | ✗ | ✗ | ✗ | ✗ | `router.py:66` |
| `/dashboard/pharmacy` | ✗ | ✗ | ✗ | ✗ | ✗ | ✓ | ✗ | `router.py:74` |
| `/dashboard/laboratory` | ✗ | ✗ | ✗ | ✓ | ✓ | ✗ | ✗ | `router.py:82` |
| `/patients/register-with-visit`, `/{id}/visits` POST | ✓ +CSRF | ✓ +CSRF | ✗ | ✗ | ✗ | ✗ | ✗ | `patients/router.py:41–44,85–88` |
| `/patients/search` GET | ✓ | ✓ | ✓ (own patients only — `doctor_user_id` filter) | ✗ | ✗ | ✗ | ✗ | `router.py:58–78` |
| `/patients/{id}` PATCH | ✓ +CSRF | ✓ +CSRF (may update phone) | ✓ +CSRF (own patients) | ✗ | ✗ | ✗ | ✗ | `router.py:104–129` |
| `/patients/visits/queue` GET | any auth (service filters by role) | same | same | same | same | same | same | `router.py:132–144` |
| `/patients/visits/{id}/status` PATCH | any auth +CSRF (service enforces transitions) | same | same | same | same | same | same | `router.py:147–165` |
| `/appointments` create/list/get/update/transition | ✓ +CSRF | ✓ +CSRF | ✓ +CSRF | ✗ | ✗ | ✗ | ✗ | `appointments/router.py:30–37` |
| `/appointments/{id}/arrive` POST | ✓ +CSRF | ✓ +CSRF | ✗ | ✗ | ✗ | ✗ | ✗ | `router.py:141–149` |
| `/consultations/*` (draft create/read/update/finish) | ✗ | ✗ | ✓ +CSRF | ✗ | ✗ | ✗ | ✗ | `consultations/router.py:33–35` |
| `/doctor-queue`, `/doctor-queue/summary` GET | ✗ | ✗ | ✓ | ✗ | ✗ | ✗ | ✗ | `doctor_queue/router.py:27–29` |
| `/visits`, `/visits/{id}`, `/visits/{id}/history` GET | any auth — **service-level** role scoping (`role_name`,`user_id` passed to service) | same | same | same | same | same | same | `visits/router.py:27–94` |
| `/billing/invoices*` + payments | ✓ +CSRF | ✓ +CSRF | ✗ | ✗ | ✗ | ✗ | ✗ | `billing/router.py:37–40` |
| `/pharmacy/medicines*`, categories | ✓ +CSRF | ✗ | ✗ | ✗ | ✗ | ✓ +CSRF | ✗ | `pharmacy/medicines/router.py:41–43` |
| `/pharmacy/stock*`, suppliers, POs, batches, balances | ✓ +CSRF | ✗ | ✗ | ✗ | ✗ | ✓ +CSRF | ✗ | `pharmacy/stock/router.py:47–49` |
| `/pharmacy/prescriptions*` | ✗ | ✗ | ✓ +CSRF | ✗ | ✗ | ✗ | ✗ | `pharmacy/prescriptions/router.py:31` |
| `/pharmacy/dispensing*` | ✓ +CSRF | ✗ | ✗ | ✗ | ✗ | ✓ +CSRF | ✗ | `pharmacy/dispensing/router.py:28–30` |
| `/laboratory/tests` GET (catalog read) | ✓ | ✗ | ✓ | ✓ | ✓ | ✗ | ✗ | `laboratory/router.py:53–57` |
| `/laboratory/tests*` writes | ✓ +CSRF | ✗ | ✗ | ✓ +CSRF | ✗ | ✗ | ✗ | `router.py:53` (CatalogManager) |
| `/laboratory/orders` queue GET | ✗ | ✗ | ✗ | ✓ | ✓ | ✗ | ✗ | `router.py:59–60` (QueueReader) |
| `/laboratory/orders/{id}` GET | ✗ | ✗ | ✓ | ✓ | ✓ | ✗ | ✗ | `router.py:63–64` (OrderReader) |
| Doctor order/item ops (add items, cancel, visit orders/reports) | ✗ | ✗ | ✓ +CSRF | ✗ | ✗ | ✗ | ✗ | `router.py:67,116,148,160,167,172,292` |
| Specimen/results entry (`PUT items/{id}/results`, collect) | ✗ | ✗ | ✗ | ✓ +CSRF | ✗ | ✗ | ✗ | `router.py:60` aliases + CSRF deps |
| Reverify / finalize / report issue / corrections | ✗ | ✗ | partial (report read) | ✗ | ✓ +CSRF | ✗ | ✗ | `router.py:51,67` aliases |

**Service-layer scoping [Verified]:**
- Lab Assistants see only their own `department_id`'s items; out-of-scope
  records return **404, not 403** (`app/modules/laboratory/access.py:34–60`).
- Doctors reach only visits/orders assigned to them (`access.py:63–91`).
- Result visibility: Pathologist sees all; Doctor sees `Finalized` only;
  Lab Assistant sees non-finalized in-scope items; **nobody else (incl.
  Admin) sees results** (`access.py:53–60`).
- Visits service filters lists by `role_name`+`user_id`
  (`visits/router.py:49–59`) — exact per-role rules live in
  `app/modules/visits/service.py` **[partially verified — service internals
  not exhaustively audited]**.
- Patient search/update scope Doctors to their own patients
  (`patients/router.py:70–78,121–128`).

**[Missing/ambiguous]:**
- `Printing Assistant` has **no** dashboard endpoint and no mounted
  printing router — every `/dashboard/*` returns 403 for this role.
- `app/modules/notifications/` and `app/modules/printing/` routers exist in
  source but are **not mounted** in `app/main.py` (19 `include_router`
  calls; neither appears).
- Visit-status transition legality is enforced inside
  `patients/service.py::transition_visit` — role→allowed-transition map not
  fully audited here.

---

## 6. CORS configuration **[Verified]**

`app/main.py:56–65` — **hardcoded**, despite the comment claiming origins
come from settings:

```python
allow_origins=["http://127.0.0.1:5173", "http://127.0.0.1:4173"]
allow_credentials=True
allow_methods=["GET","POST","PUT","PATCH","DELETE","OPTIONS"]
allow_headers=["Content-Type","Accept","X-CSRF-Token"]
```

- `settings.cors_allowed_origins` (`config.py:33–38`) exists and includes
  `http://localhost:5173`, `http://localhost:3000`, etc. — **but is never
  used**. **[Unresolved discrepancy]**
- **Consequence:** the dev frontend **must** be opened as
  `http://127.0.0.1:5173` (or `:4173` preview). `http://localhost:5173`
  sends a different `Origin` → CORS rejection on credentialed requests.
- `allow_credentials=True` + session cookie → required and present.
- `X-CSRF-Token` is an allowed header — matches the contract.
- **SameSite note [Inferred]:** cookie is `SameSite=Lax`. `127.0.0.1:5173`
  → `127.0.0.1:8000` is same-site (ports don't affect site), so the cookie
  flows on fetch/XHR. Mixing `localhost` frontend with `127.0.0.1` API (or
  vice versa) would be cross-site and `Lax` would withhold the cookie on
  POSTs — use `127.0.0.1` consistently for both.

---

## 7. Error & session-expiration behavior

| Condition | Status | Body |
|---|---|---|
| No/invalid/expired/revoked session, inactive user | 401 | `{"detail":"Session is invalid or expired."}` |
| No cookie at all | 401 | `{"detail":"Authentication required."}` |
| Idle > 20 min | 401 | `{"detail":"Session expired due to inactivity."}` (session revoked) |
| Bad/missing CSRF on protected mutation | 403 | `{"detail":"Missing or invalid CSRF token."}` |
| Role not permitted | 403 | `{"detail":"You do not have permission to perform this action."}` |
| Login failure (any cause) | 401 | `{"detail":"Invalid username or password."}` |
| Out-of-scope lab/visit record | 404 | `{"detail":"<resource> not found."}` (existence hidden) |
| Validation failure | 422 | `{"detail":[{loc,msg,type,...}]}` (FastAPI default) |
| Login rate limit | 429 | slowapi default body **[Inferred]** |
| Account lockout | — | 5 failed logins → `locked_until = now+15min` (`config.py:19–20`, `service.py:82–96`); login still returns generic 401; Admin can `POST /users/{id}/unlock` |

- `app/core/exceptions.py` is **empty** — no custom exception handlers;
  error envelope is FastAPI's default `{"detail": ...}`.
- Frontend `ApiError`/`describeErrorBody` (`frontend/src/services/api-client.ts:44–59`)
  already parses both `detail`-string and `detail[]` shapes correctly.

---

## 8. Frontend integration requirements

### Already implemented (verified in `frontend/src/`)

- `services/api-client.ts`: `baseURL` from `VITE_API_BASE_URL`
  (`/api/v1` included), `withCredentials: true`, `X-CSRF-Token` injected on
  non-GET/HEAD/OPTIONS when a token is held, `skipCsrf` escape hatch,
  `ApiError` normalization, single-fire `setUnauthorizedHandler()` on 401
  with `/auth/*` exemption and no retry.
- `services/csrf.ts`: in-memory token store, `setCsrfToken`/`clearCsrfToken`,
  `ensureCsrfToken()` deduped fetch of `GET /auth/csrf`.
- `lib/env.ts`: URL validation, dev fallback, prod-required.
- `app/providers/app-providers.tsx`: QueryClient + Theme + Tooltip
  providers; documented auth slot.
- `app/router/index.tsx`: central route table; comment marks where
  `RequireAuth` should mount.

### Required changes (not yet implemented)

1. **Auth service module** (`features/auth/`): `login()` → POST
   `/auth/login`, then `setCsrfToken(response.csrf_token)`; `logout()` →
   POST `/auth/logout` then `clearCsrfToken()`; `fetchMe()` → GET `/auth/me`.
2. **Auth context/provider**: user state (`UserPublic | null`), `isAuthenticated`,
   `isLoading` bootstrap via `useQuery(['auth','me'])` — mount inside
   `AppProviders` (router-aware, per existing comment).
3. **Protected route**: `RequireAuth` layout route wrapping module children;
   redirect unauthenticated → `/login`.
4. **Login page** at `/login` (public route outside the guard).
5. **401 wiring**: register `setUnauthorizedHandler` → clear user +
   `clearCsrfToken` + redirect `/login` (guard against loops — handler is
   already single-fire and `/auth/*`-exempt).
6. **Role-aware navigation**: `NAV_GROUPS` (`components/layout/navigation.ts`)
   is static — add per-item `roles?: string[]` and filter by
   `user.role`; note `Printing Assistant` has **no dashboard endpoint** and
   several modules 403 for it.
7. **Top navbar**: replace fictional "Hospital Administrator" with
   `user.full_name`/`user.role`; wire Log out to `logout()` (currently
   disabled placeholder).
8. **Department display**: only `department_id` available; `/departments`
   is Admin-only → non-admins can't resolve names **[gap — see §9]**.

---

## 9. Unresolved questions / missing backend capabilities

1. **CORS discrepancy:** `settings.cors_allowed_origins` is dead config;
   hardcoded list omits `localhost:5173` and `localhost:4173`. Decide:
   browse via `127.0.0.1` only, or fix backend to use settings.
2. **No department name** in `UserPublic`; `/departments` is Admin-only →
   non-admin UI cannot show department names without a backend change.
3. **No session introspection** — can't show "logged in from X devices" or
   force-logout other sessions.
4. **No CSRF/session rotation**; tokens live for the full 8 h session.
5. **No password-change endpoint** for users.
6. **429 body shape** unverified (slowapi default handler).
7. **Printing Assistant role** has no dashboard endpoint; printing router
   unmounted — unclear if intentional.
8. **Visits/patients transition rules** enforced deep in services — a
   frontend needs the allowed-transition map; not exposed via API
   **[Unresolved — may need backend doc or endpoint]**.
9. `GET /auth/csrf` requires auth — fine for this contract, but means CSRF
   can't be pre-fetched pre-login (not needed: login is CSRF-exempt).

---

## 10. Backend file reference index

| Concern | File |
|---|---|
| Auth endpoints | `app/modules/auth/router.py` |
| Session/CSRF/role deps | `app/modules/auth/dependencies.py` |
| Schemas | `app/modules/auth/schemas.py` |
| Lockout logic | `app/modules/auth/service.py` |
| Password/session hashing | `app/modules/auth/security.py` |
| Session/user models | `app/db/models.py` (`User`, `Role`, `UserSession`) |
| Settings (TTLs, lockout, rate limit) | `app/core/config.py` |
| Router mounting + CORS | `app/main.py` |
| Rate limiter | `app/core/rate_limit.py` |
| Lab access scoping | `app/modules/laboratory/access.py` |
| User admin API | `app/modules/users/router.py`, `schemas.py` |
| Per-module role wiring | `app/modules/*/router.py` |
