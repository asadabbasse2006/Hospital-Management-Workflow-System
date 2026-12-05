import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import AppShell from "../components/AppShell";
import {
  Alert,
  EmptyState,
  LoadingBlock,
  Spinner,
  StatCard,
  StatusBadge,
} from "../components/ui";
import { ROLES } from "../config";
import { formatCurrency, formatDateTime, formatNumber } from "../lib/format";
import PrintingPage from "./PrintingPage";

const m = (field, label, icon) => ({ field, label, icon });

const QUICK_LINKS = {
  [ROLES.ADMIN]: [
    { to: "/users", icon: "bi-people", title: "User Management", desc: "Manage staff accounts and roles" },
    { to: "/doctors", icon: "bi-person-badge", title: "Doctors & Fees", desc: "Review doctors and consultation fees" },
    { to: "/departments", icon: "bi-diagram-3", title: "Departments", desc: "Configure hospital departments" },
    { to: "/visits", icon: "bi-clipboard2-pulse", title: "Visit Monitoring", desc: "Track visits across all stages" },
    { to: "/billing", icon: "bi-receipt-cutoff", title: "Billing & Invoices", desc: "Manage invoices and payments" },
    { to: "/audit", icon: "bi-shield-check", title: "Audit Logs", desc: "Inspect logs and verify hash chain" },
  ],
  [ROLES.RECEPTIONIST]: [
    { to: "/patients", icon: "bi-person-plus", title: "Patients & Registration", desc: "Register patients and create visits" },
    { to: "/appointments", icon: "bi-calendar2-check", title: "Appointments", desc: "Confirm bookings and mark arrivals" },
    { to: "/visits", icon: "bi-clipboard2-pulse", title: "Visit Queue", desc: "Route waiting patients to doctors" },
    { to: "/billing", icon: "bi-receipt-cutoff", title: "Billing & Payments", desc: "Create invoices and collect fees" },
  ],
  [ROLES.DOCTOR]: [
    { to: "/consultations", icon: "bi-file-medical", title: "Consultation Queue", desc: "Open patients waiting With Doctor" },
    { to: "/prescriptions", icon: "bi-prescription2", title: "Prescriptions", desc: "Manage draft and issued prescriptions" },
    { to: "/laboratory", icon: "bi-eyedropper", title: "Lab Orders & Reports", desc: "Review finalized reports & corrections" },
    { to: "/appointments", icon: "bi-calendar2-check", title: "My Appointments", desc: "View and schedule appointments" },
  ],
  [ROLES.LAB_ASSISTANT]: [
    { to: "/laboratory", icon: "bi-eyedropper", title: "Lab Work Queue", desc: "Collect specimens & enter results" },
    { to: "/visits", icon: "bi-clipboard2-pulse", title: "Lab Stage Visits", desc: "Return completed visits to doctor" },
  ],
  [ROLES.PATHOLOGIST]: [
    { to: "/laboratory", icon: "bi-clipboard-check", title: "Verification Queue", desc: "Verify results, finalize reports & corrections" },
    { to: "/visits", icon: "bi-clipboard2-pulse", title: "Lab Stage Visits", desc: "Return completed visits to doctor" },
  ],
  [ROLES.PHARMACY]: [
    { to: "/pharmacy", icon: "bi-capsule", title: "Pharmacy Workspace", desc: "Dispense medicines, manage stock & POs" },
    { to: "/visits", icon: "bi-clipboard2-pulse", title: "Pharmacy Visit Queue", desc: "Move visits to Printing or Completed" },
  ],
};

const DASHBOARDS = {
  [ROLES.ADMIN]: {
    endpoint: "/dashboard/admin",
    title: "Dashboard Overview",
    subtitle: "Hospital administration",
    intro: "Here is an overview of your hospital's operations.",
  },

  [ROLES.RECEPTIONIST]: {
    endpoint: "/dashboard/receptionist",
    title: "Receptionist Dashboard",
    subtitle: "Manage patient registration and daily appointments.",
    intro: "Track today's arrivals and visit queue.",
    metrics: [
      m("today_appointments", "Today's Appointments", "bi-calendar2-check"),
      m("arrived_appointments", "Arrived", "bi-person-check"),
      m("pending_appointments", "Pending Appointments", "bi-hourglass-split"),
      m("waiting_visits", "Waiting Visits", "bi-people"),
      m("active_visits", "Active Visits", "bi-activity"),
      m("completed_visits_today", "Completed Today", "bi-check2-circle"),
    ],
  },

  [ROLES.DOCTOR]: {
    endpoint: "/dashboard/doctor",
    title: "Doctor Dashboard",
    subtitle: "Your clinical workload and consultation overview.",
    intro: "Review your assigned patients and consultations.",
    metrics: [
      m("assigned_active_visits", "Active Visits", "bi-activity"),
      m("pending_consultations", "Pending Consultations", "bi-hourglass-split"),
      m("completed_consultations", "Completed Consultations", "bi-check-circle"),
    ],
  },

  [ROLES.PHARMACY]: {
    endpoint: "/dashboard/pharmacy",
    title: "Pharmacy Dashboard",
    subtitle: "Monitor medicine stock and pharmacy activity.",
    intro: "Keep an eye on stock levels and dispensing.",
    metrics: [
      m("low_stock_medicines", "Low Stock Medicines", "bi-box-seam"),
      m("near_expiry_medicines", "Near Expiry", "bi-hourglass-bottom"),
      m("pending_purchase_orders", "Pending Purchase Orders", "bi-receipt"),
      m("today_dispensing_count", "Dispensed Today", "bi-capsule"),
    ],
  },
};

const LAB_METRICS = [
  {
    ...m("items_awaiting_collection", "Items Awaiting Collection", "bi-eyedropper"),
    roles: [ROLES.LAB_ASSISTANT],
  },
  {
    ...m("items_specimen_collected", "Specimens Collected", "bi-clipboard2-pulse"),
    roles: [ROLES.LAB_ASSISTANT],
  },
  {
    ...m("items_pending_verification", "Items Pending Verification", "bi-clipboard-check"),
    roles: [ROLES.PATHOLOGIST],
  },
  {
    ...m("items_reverification_requested", "Reverification Requested", "bi-arrow-repeat"),
    roles: [ROLES.LAB_ASSISTANT, ROLES.PATHOLOGIST],
  },
  {
    ...m("items_finalized", "Finalized Items", "bi-patch-check"),
    roles: [ROLES.PATHOLOGIST],
  },
  {
    ...m("outstanding_correction_requests", "Outstanding Correction Requests", "bi-exclamation-circle"),
    roles: [ROLES.PATHOLOGIST],
  },
  {
    ...m("completed_correction_requests", "Completed Correction Requests", "bi-check2-square"),
    roles: [ROLES.PATHOLOGIST],
  },
];

function labConfig(role) {
  const assistant = role === ROLES.LAB_ASSISTANT;

  return {
    endpoint: "/dashboard/laboratory",
    title: "Laboratory Dashboard",
    subtitle: assistant
      ? "Department specimen collection and processing overview."
      : "Laboratory verification and correction overview.",
    intro: assistant
      ? "Review specimens awaiting collection and your department workload."
      : "Review verification tasks and laboratory correction requests.",
    heading: assistant
      ? "Specimen Collection Workload"
      : "Verification Workload",
    metrics: LAB_METRICS.filter((metric) => metric.roles.includes(role)),
    summary: true,
  };
}

function useDashboardData(endpoint) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [stamp, setStamp] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      setData(await api(endpoint));
      setStamp(new Date());
    } catch (e) {
      if (!e.redirecting) {
        setError(e.message || "Unable to load the dashboard.");
      }
    } finally {
      setLoading(false);
    }
  }, [endpoint]);

  useEffect(() => {
    load();
  }, [load]);

  return { data, error, loading, stamp, reload: load };
}

function DoctorActiveVisits() {
  const [visits, setVisits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadVisits = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const data = await api("/doctor-queue/active-visits");
      setVisits(Array.isArray(data) ? data : []);
    } catch (e) {
      if (!e.redirecting) {
        setError(e.message || "Unable to load your active visits.");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadVisits();
  }, [loadVisits]);

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>My Active Visits</h2>
          <p>All non-completed visits currently assigned to you (all stages).</p>
        </div>
        <div className="row-actions">
          <Link to="/consultations" className="btn btn-primary btn-sm">
            <i className="bi bi-file-medical" aria-hidden="true" /> Open Consultation Queue
          </Link>
          <button
            type="button"
            className="btn btn-light btn-sm"
            onClick={loadVisits}
            disabled={loading}
          >
            {loading ? <Spinner small /> : <i className="bi bi-arrow-clockwise" aria-hidden="true" />}
            <span>Refresh</span>
          </button>
        </div>
      </div>

      <Alert>{error}</Alert>

      {loading ? (
        <LoadingBlock text="Loading your active visits..." />
      ) : visits.length === 0 ? (
        <EmptyState icon="bi-clipboard-check" title="No active visits">
          You currently have no non-completed visits assigned to you.
        </EmptyState>
      ) : (
        <div className="table-wrap" role="region" aria-label="Assigned visits" tabIndex={0}>
          <table aria-label="Assigned visits">
            <thead>
              <tr>
                <th scope="col">Visit ID</th>
                <th scope="col">Patient</th>
                <th scope="col">Patient ID</th>
                <th scope="col">Current Stage</th>
                <th scope="col">Priority</th>
                <th scope="col">Created</th>
              </tr>
            </thead>
            <tbody>
              {visits.map((visit) => (
                <tr key={visit.id}>
                  <th scope="row" className="cell-strong">{visit.visit_id}</th>
                  <td>{visit.patient_name}</td>
                  <td>{visit.patient_business_id}</td>
                  <td><StatusBadge value={visit.status} /></td>
                  <td><StatusBadge value={visit.priority} /></td>
                  <td>{formatDateTime(visit.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function DashboardView({ config, user }) {
  const { data, error, loading, stamp, reload } = useDashboardData(config.endpoint);
  const isAdmin = user.role === ROLES.ADMIN;
  const quickLinks = QUICK_LINKS[user.role] || [];

  const today = new Date().toLocaleDateString("en-PK", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  const refresh = (
    <button
      type="button"
      className="btn btn-light"
      onClick={reload}
      disabled={loading}
      aria-label="Refresh dashboard"
    >
      {loading ? <Spinner small /> : <i className="bi bi-arrow-clockwise" aria-hidden="true" />}
      <span>Refresh</span>
    </button>
  );

  return (
    <AppShell title={config.title} subtitle={config.subtitle} actions={refresh}>
      <section className="hero">
        <div>
          <h2>Welcome back, {user.full_name || user.username}</h2>
          <p>{config.intro}</p>
        </div>
        <span className="hero-date">
          <i className="bi bi-calendar3" aria-hidden="true" /> {today}
        </span>
      </section>

      <Alert>{error}</Alert>

      {loading && !data && <LoadingBlock text="Loading dashboard..." />}

      {data && isAdmin && (
        <>
          <section>
            <h2 className="section-title">Hospital Statistics</h2>
            <p className="section-sub">
              Overall system performance and activity
              {stamp ? ` · updated ${stamp.toLocaleTimeString()}` : ""}
            </p>
            <div className="grid grid-stats">
              <StatCard icon="bi-people" label="Total Users" value={formatNumber(data.total_users)} hint={`${formatNumber(data.active_users)} active users`} />
              <StatCard icon="bi-diagram-3" label="Departments" value={formatNumber(data.total_departments)} hint="Registered departments" />
              <StatCard icon="bi-person-vcard" label="Total Patients" value={formatNumber(data.total_patients)} hint="Registered patients" />
              <StatCard icon="bi-calendar2-check" label="Today's Appointments" value={formatNumber(data.today_appointments)} hint={`${formatNumber(data.total_appointments)} total appointments`} />
              <StatCard icon="bi-clipboard2-pulse" label="Total Visits" value={formatNumber(data.total_visits)} hint="All registered visits" />
              <StatCard icon="bi-activity" label="Active Visits" value={formatNumber(data.active_visits)} hint="Visits not yet completed" />
              <StatCard icon="bi-check-circle" label="Completed Visits" value={formatNumber(data.completed_visits)} hint="Completed visits" />
            </div>
          </section>

          <section>
            <h2 className="section-title">Financial Overview</h2>
            <p className="section-sub">Payments and outstanding invoice balances</p>
            <div className="grid grid-stats">
              <StatCard icon="bi-wallet2" label="Total Payments Received" value={formatCurrency(data.total_payments_received)} hint="Sum of recorded payments" tone="success" />
              <StatCard icon="bi-receipt" label="Outstanding Balance" value={formatCurrency(data.outstanding_balance)} hint="Remaining balances on non-cancelled invoices" tone={Number(data.outstanding_balance) > 0 ? "warning" : "success"} />
            </div>
          </section>
        </>
      )}

      {data && !isAdmin && (
        <section>
          {config.heading && <h2 className="section-title">{config.heading}</h2>}
          <p className="section-sub">
            Live counts from the backend dashboard
            {stamp ? ` · updated ${stamp.toLocaleTimeString()}` : ""}
          </p>
          <div className="grid grid-stats">
            {config.metrics.map((metric) => (
              <StatCard
                key={metric.field}
                icon={metric.icon}
                label={metric.label}
                value={formatNumber(data[metric.field] ?? 0)}
              />
            ))}
          </div>

          {config.summary && (
            <div className="card" style={{ marginTop: 16 }}>
              <div className="card-head">
                <div>
                  <h2>Workload Summary</h2>
                  <p>Your current laboratory workload.</p>
                </div>
              </div>
              {config.metrics.map((metric) => (
                <div className="summary-row" key={metric.field}>
                  <span>{metric.label}</span>
                  <strong>{formatNumber(data[metric.field] ?? 0)}</strong>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {user.role === ROLES.DOCTOR && <DoctorActiveVisits />}

      {quickLinks.length > 0 && (
        <section>
          <h2 className="section-title">Quick Access</h2>
          <p className="section-sub">Jump directly to your authorized workflows.</p>
          <div className="quick-links">
            {quickLinks.map((item) => (
              <Link key={item.to} to={item.to} className="quick-link">
                <i className={`bi ${item.icon}`} aria-hidden="true" />
                <div>
                  <strong>{item.title}</strong>
                  <small>{item.desc}</small>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </AppShell>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();

  if (user.role === ROLES.PRINTING) {
    return <PrintingPage />;
  }

  const config = [ROLES.LAB_ASSISTANT, ROLES.PATHOLOGIST].includes(user.role)
    ? labConfig(user.role)
    : DASHBOARDS[user.role];

  if (!config) {
    return (
      <AppShell title="Dashboard">
        <Alert type="warning">
          No dashboard is configured for the role &ldquo;{user.role}&rdquo;. Contact your administrator.
        </Alert>
      </AppShell>
    );
  }

  return <DashboardView key={user.role} config={config} user={user} />;
}
