# Patient Management — Backend Integration Contract

Audit of `app/modules/patients/` + `app/db/models.py` for the React frontend.
All behavior below is **verified against implementation**; file:line references
are given throughout. Base URL: `/api/v1`.

> Scope note: the patients router also owns the **visit queue** and **visit
> status transitions** (same module). Both are documented here because they
> share the patient/visit workflow.

---

## 1. Endpoint inventory

Router prefix `/patients`, router-level `Depends(get_current_user)` — every
endpoint requires a valid session cookie. Roles are exact backend strings.

| Method | URL | Roles | CSRF | Purpose | Evidence |
|---|---|---|---|---|---|
| POST | `/patients/register-with-visit` | Receptionist, Admin | Yes | Create patient **and** first visit atomically | `router.py:37-55` |
| GET | `/patients/search?query=` | Admin, Receptionist, Doctor | No | Search patients (max 20) | `router.py:58-78` |
| POST | `/patients/{patient_business_id}/visits` | Receptionist, Admin | Yes | Create another visit for existing patient | `router.py:81-101` |
| PATCH | `/patients/{patient_business_id}` | Admin, Receptionist, Doctor | Yes | Update permitted patient fields | `router.py:104-129` |
| GET | `/patients/visits/queue` | Any authenticated role* | No | Role-scoped open-visit queue | `router.py:132-144` |
| PATCH | `/patients/visits/{visit_business_id}/status` | Any authenticated role* | Yes | Transition visit status | `router.py:147-165` |

\* Queue/transition authorize per-role inside the service (`service.py:515-579`,
`workflow.py`); there is no router-level `require_roles`.

### Explicitly NOT implemented

- **No `GET /patients` list-all** — search is the only discovery path.
- **No `GET /patients/{id}` single-patient read** — `search` is the only
  read returning `PatientRead`.
- **No activate/deactivate** — `Patient` has no `is_active` column.
- **No patient visit-history endpoint** — `/visits/{id}/history` in the visits
  module returns *status* history, not a patient's visit list.
- **No patient delete.**
- `PatientSearchRead` schema exists (`schemas.py:190-197`) but is **unused** —
  search returns full `PatientRead`.

---

## 2. Request/response schemas (`app/modules/patients/schemas.py`)

All bodies: `extra="forbid"` → unknown fields → **422**.

### `PatientCreate` (base for register)

| Field | Type | Req | Constraints |
|---|---|---|---|
| `patient_name` | str | ✓ | 1–150 chars, whitespace stripped |
| `cnic` | str\|null | — | ≤30 chars → normalized to **13 digits** (`normalize_cnic`, `schemas.py:13-23`); non-13-digit → 422 |
| `father_or_husband_name` | str\|null | — | ≤150 |
| `location` | str\|null | — | ≤150 |
| `phone` | str\|null | — | ≤30 → normalized to `+<digits>` (`normalize_phone`, `schemas.py:26-44`); 7–15 digits after stripping; `0092…`→`92…`, `03…`→`+923…` |
| `date_of_birth` | date\|null | — | ISO `YYYY-MM-DD` |
| `gender` | str\|null | — | ≤30, free text (no enum) |
| `address` | str\|null | — | Text, no limit |

**Model validator** (`schemas.py:74-78`): at least one of `cnic`/`phone` must
be present → else 422 `"CNIC or phone number is required."`

### `RegisterPatientWithVisit` = PatientCreate +

| Field | Type | Req | Constraints |
|---|---|---|---|
| `doctor_id` | int | ✓ | `gt=0`; must be an **active user with Doctor role AND a `DoctorProfile`** → else 422 `"Select an active doctor with a configured doctor profile."` (`service.py:68-85`) |
| `priority` | str | — | `"Normal"` default; only `Normal`/`Emergency` |

### `CreateVisitRequest`

`{doctor_id: int>0, priority: "Normal"|"Emergency"}` — same rules.

### `PatientUpdateRequest` (`schemas.py:141-186`)

All fields optional; **`exclude_unset`** semantics — only sent fields change.
Updatable: `patient_name` (1–150, non-empty), `father_or_husband_name`,
`location` (≤255), `phone` (≤20, normalized; blank→null), `date_of_birth`,
`gender` (≤30), `address` (≤500). **`cnic` is NOT updatable.**
Empty body → 422 `"Provide at least one field to update."`
Post-update invariant: patient must still have cnic or phone → else 422.

### Responses

- `PatientRead` (`schemas.py:107-120`): `{id:int, patient_id:str, patient_name,
  cnic, father_or_husband_name, location, phone, date_of_birth, gender,
  address, created_at}` — note **no `updated_at`** exposed.
- `VisitRead`: `{id, visit_id, doctor_id:int, status, priority, created_at,
  closed_at}`.
- `PatientVisitResponse`: `{patient: PatientRead, visit: VisitRead}`.
- `VisitQueueRead`: `{id, visit_id, patient_business_id, patient_name,
  doctor_id, status, priority, created_at}`.

---

## 3. Business-ID generation (`service.py:38-65`)

- `patient_id`: `PAT-` + 6-digit sequence (`PAT-000001`), global counter in
  `id_sequences` table, atomically incremented via Postgres upsert.
- `visit_id`: `VIS-<year>-` + 5-digit sequence, year = **Asia/Karachi**
  (`VIS-2026-00001`), per-year counter `visit_<year>`.
- Path params use these **business IDs** (strings), not integer PKs.
  Lookups uppercase + strip input (`service.py:252,368,451`).

## 4. Data model — `patients` table (`app/db/models.py:97-148`)

| Column | Type | Null | Notes |
|---|---|---|---|
| `id` | Integer PK | — | internal only, never exposed as business id |
| `patient_id` | String(20) | NOT NULL | unique; `PAT-XXXXXX` |
| `patient_name` | String(150) | NOT NULL | |
| `cnic` | String(30) | NULL | **unique**; normalized 13 digits |
| `father_or_husband_name` | String(150) | NULL | |
| `location` | String(150) | NULL | |
| `phone` | String(30) | NULL | **unique**; normalized `+…` |
| `date_of_birth` | Date | NULL | |
| `gender` | String(30) | NULL | free text |
| `address` | Text | NULL | |
| `created_at` / `updated_at` | DateTime(tz) | NOT NULL | server defaults |

Constraints: `patient_has_cnic_or_phone` (at least one non-blank),
`cnic_not_blank`, `phone_not_blank`. **Unique on `cnic` AND `phone`** —
either duplicate → conflict.

`visits` (`models.py:186-256`): `visit_id` String(30) unique, FKs
`patient_id→patients.id`, `doctor_id→users.id`, `appointment_id` (unique,
nullable), `parent_visit_id` self-FK; `status` check-in list
`('Visits','Lab Tests','With Doctor','Pharmacy','Printing','Receptionist',
'Completed')`; `priority` `('Normal','Emergency')`; index
`(doctor_id,status,priority,created_at)` + `(patient_id,created_at)`.
`VisitStatusHistory` records every transition with actor + reason.

## 5. Endpoint behavior details

### POST `/patients/register-with-visit` → 201

Roles: Receptionist, Admin. CSRF required.
1. Duplicate pre-check: if **either** cnic **or** phone matches any patient →
   **409** `"A patient with this CNIC or phone number already exists…"`
   (`service.py:88-110`).
2. Invalid doctor → 422 (see above).
3. `IntegrityError` → 409 generic constraint message (`service.py:226-234`).
4. Audit: `PATIENT_CREATED` + `VISIT_CREATED`, one transaction — patient and
   visit commit or roll back together.

### GET `/patients/search?query=`

Query param `query`: **required, 1–100 chars** (422 outside).
Matching (`service.py:290-339`): exact `patient_id` (case-insensitive via
`.upper()`), OR normalized CNIC when input has exactly 13 digits, OR
normalized phone when ≥7 digits. Whitespace-only → 422.
**Doctor role**: results restricted to patients having ≥1 visit assigned to
that doctor (`service.py:326-334`).
Ordering `created_at DESC`, **`LIMIT 20` hard cap** — no pagination params.
Returns `list[PatientRead]` (empty list = no match, **not** 404).

### POST `/patients/{patient_business_id}/visits` → 201

Roles: Receptionist, Admin. CSRF. 404 `"Patient not found."` for unknown ID.
Same doctor/priority validation; audit `VISIT_CREATED`. New visit starts at
status `"Receptionist"`, `parent_visit_id=NULL`.
`IntegrityError` → 409 `"A database constraint conflicted. Please retry."`

### PATCH `/patients/{patient_business_id}`

Roles: Admin, Receptionist, Doctor — **but field-level rules**:
- `phone` in body and role not in (Receptionist, Admin) → **403**
  `"Only Receptionists can update a patient's phone number."`
  (`service.py:360-364`) — note Admin is also allowed despite the message.
- Doctor: patient must have ≥1 visit assigned to them, else **404**
  (existence hidden, `service.py:378-391`).
- Unknown patient → 404. `cnic` cannot be changed (not in schema → 422
  `extra="forbid"`).
- Duplicate phone/cnic on flush → 409 `"The updated details conflict…"`
- Audit: `PATIENT_UPDATED` with `updated_fields` list.

### GET `/patients/visits/queue`

Any authenticated role. Role→statuses map (`service.py:521-528`):
Receptionist→`[Receptionist, Visits]`; Doctor→`[With Doctor]` **own visits
only**; Lab Assistant/Pathologist→`[Lab Tests]`; Pharmacy Assistant→
`[Pharmacy]`; Printing Assistant→`[Printing]`; **Admin→all six open
statuses**. Unknown role → 403. Sorted: `Emergency` first, then
`created_at ASC`. Excludes `Completed`.

### PATCH `/patients/visits/{visit_business_id}/status`

Any authenticated role + CSRF. Body:
`{status: "With Doctor"|"Lab Tests"|"Pharmacy"|"Printing"|"Completed",
reason?: str≤500}` (`schemas.py:200-210`).

Transition matrix (`workflow.py` — exact):

| From | Role | Allowed targets |
|---|---|---|
| `Receptionist`, `Visits` | Receptionist | `With Doctor` |
| `With Doctor` | Doctor | `Lab Tests`, `Pharmacy`, `Printing` |
| `Lab Tests` | Lab Assistant, Pathologist | `With Doctor` |
| `Pharmacy` | Pharmacy Assistant | `Printing`, `Completed` |
| `Printing` | Printing Assistant | `Completed` |
| `Completed` | — | (terminal) |

- Unknown visit → 404; **Doctor may only transition own visits** (404
  otherwise, `service.py:455`).
- Illegal transition → **403** `"Role '<r>' cannot change a visit from
  '<a>' to '<b>'."`
- `Completed` sets `closed_at` (Asia/Karachi now). Every transition writes
  `VisitStatusHistory` + audit `VISIT_STATUS_CHANGED`.
- Row locked `with_for_update()` during transition.

## 6. Error catalog

| Status | When | Body `detail` |
|---|---|---|
| 401 | no/expired session | auth contract §7 |
| 403 | role not permitted / CSRF / field-level / bad transition | varies |
| 404 | patient/visit not found or out of scope | `"Patient not found."` / `"Visit not found."` |
| 409 | duplicate cnic/phone pre-check or IntegrityError | registration/update messages above |
| 422 | schema validation, empty update, no cnic+phone, bad doctor, empty query | Pydantic/FastAPI or custom strings |

## 7. Audit actions emitted

`PATIENT_CREATED`, `PATIENT_UPDATED` (with `updated_fields`),
`VISIT_CREATED` (details incl. `patient_id`, `doctor_id`, `priority`),
`VISIT_STATUS_CHANGED` (`from_status`/`to_status`). All in the same DB
transaction as the mutation.

## 8. Frontend implications / cautions

- **Search, not browse**: no list-all endpoint — UI must be search-driven
  (patient_id / CNIC / phone), expect ≤20 results, no pagination.
- **Registration is always register+visit**: there is no "create patient
  only" endpoint; every new patient gets a first visit (needs a valid
  active doctor).
- **CNIC/phone are the identity keys**: duplicates blocked on either;
  normalization happens server-side — send raw user input, display the
  normalized `+…`/13-digit form returned.
- **Business IDs are the public handle** (`PAT-…`, `VIS-…`); integer PKs
  never leave the backend.
- **Doctor scoping is invisible**: Doctor search/update returns 404 for
  unassigned patients — UI should treat 404 as "not available to you",
  not "doesn't exist".
- **Phone updates are Receptionist/Admin-only** even though Doctors can
  PATCH other fields — disable phone field per role.
- Queue/status UX must reflect the transition matrix — illegal transitions
  are 403s, not silent no-ops.
- Postgres-specific sequence upserts (`pg_insert`) — fine on the real
  backend; the local SQLite dev DB used `create_all` and lacks
  `id_sequences` semantics verification (caveat for local testing only).

## 9. Backend file references

- Router: `app/modules/patients/router.py`
- Schemas/validators: `app/modules/patients/schemas.py`
- Service/ID-gen/audit: `app/modules/patients/service.py`
- Transition matrix: `app/modules/patients/workflow.py`
- Models: `app/db/models.py` (`Patient` L97, `Visit` L186,
  `VisitStatusHistory` L410, `IdSequence`, `Appointment` L151)
- ID utility: `app/core/ids.py` (`yearly_code`, `next_sequence`)
- Auth deps: `app/modules/auth/dependencies.py`
- Audit actions: `app/modules/audit/service.py`
