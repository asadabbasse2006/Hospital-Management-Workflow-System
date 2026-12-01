# React migration: change and test report

## What changed
The vanilla HTML/CSS/JS frontend (previous deliverable) was rebuilt as a React single-page app with one theme. Business logic, endpoints and payloads were ported from the original pages; no backend change is assumed.

| Area | Result |
|---|---|
| Auth | Session cookie + `credentials: "include"`; CSRF token fetched lazily and kept in memory; 401 sends the user to login; 403 clears the token so the next write refetches it |
| Routing | `/login`, `/dashboard` (role-specific), `/patients`, `/appointments`, `/users`, `/departments`; unknown paths go to the dashboard |
| Role access | Same lists as before: Patients and Appointments for Admin, Receptionist, Doctor; Users and Departments for Admin. Other roles are redirected to the dashboard |
| Dashboards | One page, per-role metric definitions (Admin, Receptionist, Doctor, Pharmacy Assistant, Lab Assistant, Pathologist); Printing Assistant sees a "not available yet" page |
| Modules | Users (create, edit, activate/deactivate, unlock), Departments (create, edit, status), Patients (search, details, edit, register with first visit, create visit, update visit status), Appointments (create, edit, confirm, register arrival) |
| Font | Inter is bundled with the app (no external font request) |

## Fixes carried over or made during the port
- Forgot-password endpoint and simulated login removed (no such backend contract).
- Appointment "register arrival" no longer re-prompts in a loop after an error (it retried itself recursively before).
- Appointments, departments and users load every page of results (batches of 100) instead of only the first 100.
- Patient search no longer relies on a global `window` variable.
- Unused modules are not linked: Visits, Consultations, Billing, Pharmacy, full Laboratory, Audit Logs, Printing screens.

## Testing (what was and was not verified)
70 automated browser checks (Chromium via Playwright) against the production build, using a **throwaway mock of the backend written for testing** (not included). Response shapes were inferred from the original frontend code.

Passed: login and logout for all 7 roles, role-specific titles, sidebar items and metrics; session survives a reload; nothing in local/sessionStorage; bad login and empty form errors; unauthenticated and wrong-role access; navigation across all modules; create department, deactivate department, create user (with password validation), patient search/details/register, create appointment with patient picker, register arrival; every POST/PATCH carried `X-CSRF-Token` and a session; no console errors; phone and tablet layouts without sideways scrolling; mobile menu open/close.

Not verified (needs your real backend): actual response fields for each endpoint, CORS/cookie behavior with your origins, role permissions per endpoint, edit flows for users/departments/patients/appointments, create visit and visit status update (ported from the original code, not exercised in the browser test).

## Known gaps / assumptions
- The Doctor appointment form uses the logged-in user's id as the doctor id (as the original did); confirm that matches your backend.
- `/doctors` must be readable by Receptionists for registration and visit creation.
- The backend CORS configuration must list the new frontend origin (5173/4173).
