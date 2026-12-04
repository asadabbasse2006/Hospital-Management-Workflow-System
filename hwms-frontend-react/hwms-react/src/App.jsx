import { Navigate, Route, Routes } from "react-router-dom";
import RequireAuth from "./components/RequireAuth";
import { ROUTE_ROLES } from "./config";

import LoginPage from "./pages/LoginPage";
import DashboardPage from "./pages/DashboardPage";
import UsersPage from "./pages/UsersPage";
import DoctorsPage from "./pages/DoctorsPage";
import DepartmentsPage from "./pages/DepartmentsPage";
import AuditLogsPage from "./pages/AuditLogsPage";
import PatientsPage from "./pages/PatientsPage";
import AppointmentsPage from "./pages/AppointmentsPage";
import VisitsPage from "./pages/VisitsPage";
import BillingPage from "./pages/BillingPage";
import ConsultationsPage from "./pages/ConsultationsPage";
import PrescriptionsPage from "./pages/PrescriptionsPage";
import LaboratoryPage from "./pages/LaboratoryPage";
import PharmacyPage from "./pages/PharmacyPage";
import PrintingPage from "./pages/PrintingPage";
import ProfilePage from "./pages/ProfilePage";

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
      <Route path="/appointments" element={guard("appointments", <AppointmentsPage />)} />
      <Route path="/visits" element={guard("visits", <VisitsPage />)} />
      <Route path="/billing" element={guard("billing", <BillingPage />)} />
      <Route path="/consultations" element={guard("consultations", <ConsultationsPage />)} />
      <Route path="/prescriptions" element={guard("prescriptions", <PrescriptionsPage />)} />
      <Route path="/laboratory" element={guard("laboratory", <LaboratoryPage />)} />
      <Route path="/pharmacy" element={guard("pharmacy", <PharmacyPage />)} />
      <Route path="/printing" element={guard("printing", <PrintingPage />)} />
      <Route path="/users" element={guard("users", <UsersPage />)} />
      <Route path="/doctors" element={guard("doctors", <DoctorsPage />)} />
      <Route path="/departments" element={guard("departments", <DepartmentsPage />)} />
      <Route path="/audit" element={guard("audit", <AuditLogsPage />)} />
      <Route path="/profile" element={guard("profile", <ProfilePage />)} />

      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}
