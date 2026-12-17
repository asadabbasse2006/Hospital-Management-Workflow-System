import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router-dom";
import ErrorBoundary from "./components/ErrorBoundary";
import RequireAuth from "./components/RequireAuth";
import { LoadingBlock } from "./components/ui";
import { ROUTE_ROLES } from "./config";
import NotFoundPage from "./pages/NotFoundPage";

const HomePage = lazy(() => import("./pages/HomePage"));
const LoginPage = lazy(() => import("./pages/LoginPage"));
const DashboardPage = lazy(() => import("./pages/DashboardPage"));
const UsersPage = lazy(() => import("./pages/UsersPage"));
const DoctorsPage = lazy(() => import("./pages/DoctorsPage"));
const DepartmentsPage = lazy(() => import("./pages/DepartmentsPage"));
const AuditLogsPage = lazy(() => import("./pages/AuditLogsPage"));
const PatientsPage = lazy(() => import("./pages/PatientsPage"));
const AppointmentsPage = lazy(() => import("./pages/AppointmentsPage"));
const VisitsPage = lazy(() => import("./pages/VisitsPage"));
const BillingPage = lazy(() => import("./pages/BillingPage"));
const ConsultationsPage = lazy(() => import("./pages/ConsultationsPage"));
const PrescriptionsPage = lazy(() => import("./pages/PrescriptionsPage"));
const LaboratoryPage = lazy(() => import("./pages/LaboratoryPage"));
const PharmacyPage = lazy(() => import("./pages/PharmacyPage"));
const PrintingPage = lazy(() => import("./pages/PrintingPage"));
const ProfilePage = lazy(() => import("./pages/ProfilePage"));

const guard = (key, element) => (
  <RequireAuth roles={ROUTE_ROLES[key]}>
    {element}
  </RequireAuth>
);

export default function App() {
  return (
    <ErrorBoundary>
      <Suspense fallback={<LoadingBlock text="Loading page..." />}>
        <Routes>
          <Route path="/" element={<HomePage />} />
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
          <Route
            path="/profile"
            element={
              <RequireAuth>
                <ProfilePage />
              </RequireAuth>
            }
          />

          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}
