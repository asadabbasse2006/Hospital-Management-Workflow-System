# Al-Shifa HWMS frontend (React)

React 18 + Vite + React Router. Theme: "Clinical Blue" (deep navy sidebar, white cards, light-blue surfaces).

## Run
```
npm install
npm run dev        # http://127.0.0.1:5173
npm run build      # production build in dist/
npm run preview    # serves dist/ on http://127.0.0.1:4173
```
Start the FastAPI backend on http://127.0.0.1:8000 first.

## Configuration
- API base URL: `src/config.js` (default `http://127.0.0.1:8000/api/v1`) or `VITE_API_BASE_URL` in `.env.local` (see `.env.example`).
- **CORS:** because the app calls the API directly with cookies, the backend must allow the frontend origin
  (`http://127.0.0.1:5173` for dev, `http://127.0.0.1:4173` for preview) with credentials. Use `127.0.0.1`
  consistently (not `localhost`) so the session cookie is sent.
- Roles, navigation and per-route role lists: `src/config.js`.

## Structure
```
src/
  config.js              API URL, roles, navigation
  api/client.js          fetch wrapper: cookies, in-memory CSRF token, 401 handling, error messages
  auth/AuthContext.jsx   session state, login, logout
  components/            AppShell (sidebar/topbar), RequireAuth, Toast, ui (Modal, Badge, Pagination, ...)
  pages/                 Login, Dashboard (all roles), Users, Departments, Patients, Appointments, Printing
  styles/theme.css       all design tokens and component styles
```
Reports: `docs/CHANGE_AND_TEST_REPORT.md`.
