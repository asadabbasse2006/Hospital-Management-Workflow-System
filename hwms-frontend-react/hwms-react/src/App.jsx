
import { Navigate, Route, Routes } from "react-router-dom";
import RequireAuth from "./components/RequireAuth";
import { ROUTE_ROLES } from "./config";

import LoginPage from "./pages/LoginPage";
import DashboardPage from "./pages/DashboardPage";
import UsersPage from "./pages/UsersPage";
import DepartmentsPage from "./pages/DepartmentsPage";
import PatientsPage from "./pages/PatientsPage";
import AppointmentsPage from "./pages/AppointmentsPage";
import ConsultationsPage from "./pages/ConsultationsPage";

const guard = (key, element) => (
  <RequireAuth roles={ROUTE_ROLES[key]}>
    {element}
  </RequireAuth>
);

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      <Route
        path="/dashboard"
        element={
          <RequireAuth>
            <DashboardPage />
          </RequireAuth>
        }
      />

      <Route path="/patients" element={guard("patients", <PatientsPage />)} />
      <Route
        path="/appointments"
        element={guard("appointments", <AppointmentsPage />)}
      />
      <Route
        path="/consultations"
        element={guard("consultations", <ConsultationsPage />)}
      />
      <Route path="/users" element={guard("users", <UsersPage />)} />
      <Route
        path="/departments"
        element={guard("departments", <DepartmentsPage />)}
      />

      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
