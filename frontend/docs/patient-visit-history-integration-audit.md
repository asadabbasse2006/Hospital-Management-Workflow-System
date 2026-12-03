# Patient Visit History — Backend Contract & Feasibility Audit

**Batch:** Phase 4, Batch 8 (inspection only — no implementation)
**Date basis:** current working tree; all findings cite source.

Labels: **Verified** = read directly from implementation · **Inferred** = conclusion from verified facts · **Proposed** = recommended future behavior · **Requires approval** = product/authorization decision not defined by code.

---

## 1. Executive summary

- **No existing endpoint returns "all visits for one patient."** The queue endpoint excludes completed/other-stage visits and cannot filter by patient. The newer `app/modules/visits/` module has a paginated visit list and per-visit detail/history, but **no patient filter** — client-side filtering would break pagination and role scoping.
- **A new backend endpoint is required.** Recommended: `GET /api/v1/patients/{patient_business_id}/visits` returning a paginated minimal visit list.
- The DB already has the ideal index (`ix_visits_patient_created` on `patient_id, created_at`) — **no schema change needed**.
- Role semantics for history are **partially defined** (Admin/Receptionist global, Doctor own-only, department roles stage-locked) — extending history access to department roles or cross-doctor patient views **requires product-owner approval**.

## 2. Existing endpoint inventory

### Patient module (`app/modules/patients/router.py`, prefix `/api/v1/patients`)

| Endpoint | Auth | Roles | Returns | Patient filter? | Pagination? | History-suitable? |
|---|---|---|---|---|---|---|
| `GET /search?query=` | session | Admin, Receptionist, Doctor (Doctor: own patients only) | `list[PatientRead]` | n/a (it IS the patient lookup) | none — hard LIMIT 20 | No — patients, not visits |
| `GET /visits/queue` | session | all 7 roles (unmapped → 403) | `list[VisitQueueRead]` | **No** | none | **No** — see §4 |
| `POST /register-with-visit` | session+CSRF | Receptionist, Admin | `PatientVisitResponse` | — | — | mutation |
| `POST /{patient_id}/visits` | session+CSRF | Receptionist, Admin | `PatientVisitResponse` | path patient | — | mutation |
| `PATCH /{patient_id}` | session+CSRF | Admin, Receptionist, Doctor | `PatientRead` | path patient | — | mutation |
| `PATCH /visits/{visit_id}/status` | session+CSRF | any auth; matrix enforces | `VisitRead` | — | — | mutation |

**Why `/patients/visits/queue` is NOT history** (**Verified**, `service.py:515-575`):
- `WHERE Visit.status IN (<role statuses>)` — only *open* statuses; `Completed` is excluded for every role.
- Doctor forced `doctor_id == user_id`; department roles see only their stage.
- Ordering Emergency-first, `created_at` ASC — queue semantics, not chronological history.
- Returns `VisitQueueRead` — no `closed_at`, no doctor name, no updated_at.

### Visits module (`app/modules/visits/router.py`, prefix `/api/v1/visits`) — **previously undocumented in the patient contract**

| Endpoint | Auth | Roles / scoping | Returns | Params |
|---|---|---|---|---|
| `GET /visits` | session | `_allowed_visit_statuses` (service.py:21-33): **Admin/Receptionist → all statuses incl. Completed**; Doctor → all statuses but forced `doctor_id=user_id`; Lab Assistant/Pathologist→`Lab Tests`, Pharmacy→`Pharmacy`, Printing→`Printing`; others 403 | `list[VisitRead]` | `status`, `priority`, `doctor_id`, `start_date`, `end_date`, `offset` (≥0), `limit` (1-100, default 50) |
| `GET /visits/{visit_business_id}` | session | `_check_visit_access` (service.py:36-59): Admin/Receptionist global; Doctor own-only→404; dept roles only while visit is in their stage→404 | `VisitRead` | — |
| `GET /visits/{visit_business_id}/history` | session | same access check | `list[VisitHistoryRead]` | — |

**`VisitRead`** (visits/schemas.py:18-32): `id, visit_id, patient_id, patient_business_id, patient_name, doctor_id, doctor_name, status, priority, created_at, updated_at, closed_at` — richer than the queue row (includes `doctor_name` resolved via join, `updated_at`, `closed_at`).

**`VisitHistoryRead`** (schemas.py:35-44): `id, from_status, to_status, reason, changed_by_user_id, changed_by_name, changed_at` — this is the **status-transition audit trail for one visit**, NOT a patient's visit list. Name is misleading; do not confuse with patient visit history.

**Gap:** `list_visits` accepts no `patient_id`/`patient_business_id` filter (**Verified**, service.py:81-93). Adding client-side filtering over paginated results would (a) break `limit/offset` correctness, (b) require fetching other patients' rows the role may legitimately see but the UI must not display. Not viable.

## 3. Model findings (`app/db/models.py`)

`Visit` (lines 186-260+):

| Field | Type | Nullable | Notes |
|---|---|---|---|
| `id` | int PK | no | internal |
| `visit_id` | str(30) unique | no | business ID `VIS-YYYY-NNNNN` via `id_sequences` |
| `patient_id` | FK→patients.id RESTRICT | no | **history query key** |
| `appointment_id` | FK→appointments.id RESTRICT | yes | optional link |
| `doctor_id` | FK→users.id RESTRICT | no | assigned doctor |
| `parent_visit_id` | FK→visits.id RESTRICT | yes | self-FK; **Inferred**: revisit/chain linkage — populated only on some creation paths (not verified which); nullable so not required for history |
| `status` | str(30) CHECK ∈ 7 values | no | default `'Receptionist'` |
| `priority` | str(20) CHECK Normal/Emergency | no | default `'Normal'` |
| `created_at` / `updated_at` / `closed_at` | timestamptz | created/updated no; closed yes | `closed_at` set on →Completed (`service.py:477-478`) |

**Indexes (Verified, models.py:203-214):**
- `ix_visits_doctor_status_priority_created(doctor_id, status, priority, created_at)`
- **`ix_visits_patient_created(patient_id, created_at)`** — exactly matches `WHERE patient_id=? ORDER BY created_at DESC`; no new index needed.
- `uq_visits_appointment_id` unique.

**Patient** has `patient_id` business string unique; `PatientRead` exposes name/CNIC/phone/DOB/gender/address/created_at.

## 4. Visit lifecycle findings

- **Registration** creates patient + first visit atomically (`register-with-visit`); **return visit** creates a separate `Visit` row for the same `patient_id` (`POST /{id}/visits`) — **Verified**.
- Transitions via `transition_visit` (patients/service.py:439+): matrix-checked, `closed_at` stamped on Completed, audit `VISIT_STATUS_CHANGED` recorded in-transaction.
- **Completed visits are retained** — no delete/archive path exists anywhere in patients or visits modules (**Verified** by absence; no DELETE endpoints).
- Visit records are never overwritten — status mutates in place, history rows appended to `visit_history` table (implied by `VisitHistoryRead`/`get_visit_history`).
- Editing a patient (`PATCH /{id}`) touches only `patients` columns — visits unaffected (**Verified**).
- Timestamps are server-generated (`func.now()`, Asia/Karachi for `closed_at`) — reliable for chronological display (**Verified**).

## 5. Role-based access matrix (history-relevant)

| Role | Patient search | `GET /visits` list | `GET /visits/{id}` | History suitability today |
|---|---|---|---|---|
| Admin | global | **all statuses, all patients, paginated** | global | closest existing read — lacks patient filter |
| Receptionist | global | **all statuses, all patients** | global | same |
| Doctor | own patients only | all statuses **own visits only** | own only (404 else) | cannot see other doctors' visits for same patient |
| Lab Assistant / Pathologist | — (search 403? — search allows only Admin/Receptionist/Doctor per contract) | `Lab Tests` only | only while in Lab Tests | **cannot see completed/historical visits** |
| Pharmacy Assistant | — | `Pharmacy` only | stage-locked | same |
| Printing Assistant | — | `Printing` only | stage-locked | same |

**Open questions (Requires approval):**
- Should Doctor see *all* visits for a patient they treat, or only own? Current visit-module scoping is strictly own-`doctor_id`.
- Should department roles (Lab/Pharmacy/Printing) see patient history at all? Today they lose access the moment a visit leaves their stage.
- Should Receptionist/Admin history include CNIC/phone? Recommend **no** — minimum fields only.

## 6. Privacy & audit

- Mutations audited: `patient.created`, `patient.updated`, `visit.created`, `visit.status_changed` (`audit/service.py:38-43`); patients service records in-transaction.
- **Reads are not audited** anywhere (**Verified** — no `audit.record` on GET paths). A history endpoint exposing longitudinal patient data is a reasonable candidate for a read-audit event — **Proposed, requires approval** (would be a new audit action).
- Minimum recommended response fields: `visit_id, status, priority, doctor_id (+doctor_name if join is cheap — visits module already resolves it), created_at, updated_at, closed_at`. Patient identity is implied by the path param; include `patient_name`/`patient_business_id` only if the UI needs disambiguation — **Proposed**.

## 7. Pagination & performance

- Query pattern `WHERE patient_id=? ORDER BY created_at DESC` is fully covered by `ix_visits_patient_created` — index-only ordering, no sort step.
- Patient visit counts are small (tens, not thousands) — **Proposed**: `limit`/`offset` consistent with `GET /visits` (default 50, max 100) is sufficient; cursor pagination unnecessary.
- Existing convention: offset/limit already used by visits module — match it.

## 8. API suitability decision

| Option | Verdict |
|---|---|
| `/patients/visits/queue` | **Rejected** — open statuses only, no patient filter, queue ordering |
| `GET /visits` (+client filter) | **Rejected** — no patient param; pagination leakage; dept roles can't see history anyway |
| `GET /visits/{id}/history` | **Rejected** — per-visit transition audit, not patient visit list |
| **New endpoint** | **Required** |

## 9. Recommended future contract (Proposed)

```
GET /api/v1/patients/{patient_business_id}/visits
    ?limit=50&offset=0            # match GET /visits conventions
→ 200 list[PatientVisitHistoryRead]
```

`PatientVisitHistoryRead` (minimal): `visit_id, status, priority, doctor_id, doctor_name?, created_at, updated_at, closed_at` (+ optionally `patient_name`/`patient_business_id` for self-contained rows).

- Path param: existing business-ID convention, `encodeURIComponent` client-side (matches `updatePatient`).
- Auth: session; roles — **Proposed** Admin/Receptionist global; Doctor scoped (own visits only OR all patient visits — **requires approval**); department roles **requires approval** (currently stage-locked).
- Errors: 401 via existing flow; 403 role; 404 unknown patient (and intentionally concealed for scoped Doctors — matches existing 404-concealment convention); 422 bad params.
- Ordering: `created_at DESC` (newest first) — history convention; differs from queue's ASC, which is correct.

## 10. Frontend readiness

- Directory rows already carry `patient_id` — a "Visit history" action slots beside Edit/New visit.
- Dialog vs page: history lists grow → **Proposed** dedicated route `/patients/{id}/history` or a wide dialog; either fits existing `RequireModuleAccess` + TanStack patterns.
- Query key `['patients', patientId, 'visits', {limit, offset}]` fits conventions; non-auth key → auto-cleared on logout/expiry (Batch 2 fix).
- Cannot show doctor *names* unless backend joins (visits module already does `doctor_name` — reuse that join pattern).
- Cannot show per-visit transition audit unless backend also exposes `VisitHistoryRead` rows — optional expansion, **requires approval**.

## 11. Unresolved decisions requiring approval

1. Doctor scope: own visits only vs all visits for treated patients.
2. Department-role access to history (currently impossible past their stage).
3. Whether history reads should write audit events.
4. Whether to include transition-level detail (`VisitHistoryRead`) per visit.
5. Pagination envelope vs bare list (visits module uses bare list + limit/offset — recommend matching).

## 12. Source references

- `app/modules/patients/router.py:81-165` — patient endpoints
- `app/modules/patients/service.py:515-575` — queue role map & ordering; `:439-479` — transitions/closed_at
- `app/modules/patients/workflow.py:2-39` — transition matrix
- `app/modules/patients/schemas.py:93-224` — request/response schemas
- `app/modules/visits/router.py:34-87` — list/detail/history endpoints
- `app/modules/visits/service.py:13-33,36-59,81-136,139-204` — role scoping
- `app/modules/visits/schemas.py:18-44` — VisitRead / VisitHistoryRead
- `app/db/models.py:186-260` — Visit model, indexes
- `app/modules/audit/service.py:38-43` — audit actions
- `frontend/src/features/patients/patient-service.ts` — existing client surface

## 13. Final recommendation

**Implement a new backend endpoint** — `GET /api/v1/patients/{patient_business_id}/visits` — reusing the `ix_visits_patient_created` index, the visits module's `VisitRead`/doctor-name join, offset/limit conventions, and the existing role-scoping helpers. Frontend can then add a read-only history view without further backend changes beyond the approved role matrix.
