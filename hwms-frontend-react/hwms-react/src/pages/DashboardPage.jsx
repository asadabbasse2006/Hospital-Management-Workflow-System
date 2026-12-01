import { useCallback, useEffect, useState } from "react";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import AppShell from "../components/AppShell";
import { Alert, LoadingBlock, Spinner, StatCard } from "../components/ui";
import { ROLES } from "../config";
import { formatCurrency, formatNumber } from "../lib/format";
import PrintingPage from "./PrintingPage";

const m = (field, label, icon) => ({ field, label, icon });

const DASHBOARDS = {
  [ROLES.ADMIN]: { endpoint: "/dashboard/admin", title: "Dashboard Overview", subtitle: "Hospital administration", intro: "Here is an overview of your hospital's operations." },
  [ROLES.RECEPTIONIST]: {
    endpoint: "/dashboard/receptionist", title: "Receptionist Dashboard", subtitle: "Manage patient registration and daily appointments.", intro: "Track today's arrivals and visit queue.",
    metrics: [
      m("today_appointments", "Today's Appointments", "bi-calendar2-check"), m("arrived_appointments", "Arrived", "bi-person-check"),
      m("pending_appointments", "Pending Appointments", "bi-hourglass-split"), m("waiting_visits", "Waiting Visits", "bi-people"),
      m("active_visits", "Active Visits", "bi-activity"), m("completed_visits_today", "Completed Today", "bi-check2-circle"),
    ],
  },
  [ROLES.DOCTOR]: {
    endpoint: "/dashboard/doctor", title: "Doctor Dashboard", subtitle: "Your clinical workload and consultation overview.", intro: "Review your assigned patients and consultations.",
    metrics: [
      m("assigned_active_visits", "Active Visits", "bi-activity"), m("pending_consultations", "Pending Consultations", "bi-hourglass-split"),
      m("completed_consultations", "Completed Consultations", "bi-check-circle"),
    ],
  },
  [ROLES.PHARMACY]: {
    endpoint: "/dashboard/pharmacy", title: "Pharmacy Dashboard", subtitle: "Monitor medicine stock and pharmacy activity.", intro: "Keep an eye on stock levels and dispensing.",
    metrics: [
      m("low_stock_medicines", "Low Stock Medicines", "bi-box-seam"), m("near_expiry_medicines", "Near Expiry", "bi-hourglass-bottom"),
      m("pending_purchase_orders", "Pending Purchase Orders", "bi-receipt"), m("today_dispensing_count", "Dispensed Today", "bi-capsule"),
    ],
  },
};

const LAB_METRICS = [
  { ...m("items_awaiting_collection", "Items Awaiting Collection", "bi-eyedropper"), roles: [ROLES.LAB_ASSISTANT] },
  { ...m("items_specimen_collected", "Specimens Collected", "bi-clipboard2-pulse"), roles: [ROLES.LAB_ASSISTANT] },
  { ...m("items_pending_verification", "Items Pending Verification", "bi-clipboard-check"), roles: [ROLES.PATHOLOGIST] },
  { ...m("items_reverification_requested", "Reverification Requested", "bi-arrow-repeat"), roles: [ROLES.LAB_ASSISTANT, ROLES.PATHOLOGIST] },
  { ...m("items_finalized", "Finalized Items", "bi-patch-check"), roles: [ROLES.PATHOLOGIST] },
  { ...m("outstanding_correction_requests", "Outstanding Correction Requests", "bi-exclamation-circle"), roles: [ROLES.PATHOLOGIST] },
  { ...m("completed_correction_requests", "Completed Correction Requests", "bi-check2-square"), roles: [ROLES.PATHOLOGIST] },
];

function labConfig(role) {
  const assistant = role === ROLES.LAB_ASSISTANT;
  return {
    endpoint: "/dashboard/laboratory", title: "Laboratory Dashboard",
    subtitle: assistant ? "Department specimen collection and processing overview." : "Laboratory verification and correction overview.",
    intro: assistant ? "Review specimens awaiting collection and your department workload." : "Review verification tasks and laboratory correction requests.",
    heading: assistant ? "Specimen Collection Workload" : "Verification Workload",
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
      if (!e.redirecting) setError(e.message || "Unable to load the dashboard.");
    } finally {
      setLoading(false);
    }
  }, [endpoint]);

  useEffect(() => { load(); }, [load]);
  return { data, error, loading, stamp, reload: load };
}

function DashboardView({ config, user }) {
  const { data, error, loading, stamp, reload } = useDashboardData(config.endpoint);
  const isAdmin = user.role === ROLES.ADMIN;
  const today = new Date().toLocaleDateString("en-PK", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

  const refresh = (
    <button type="button" className="btn btn-light" onClick={reload} disabled={loading} aria-label="Refresh dashboard">
      {loading ? <Spinner small /> : <i className="bi bi-arrow-clockwise" aria-hidden="true" />} <span>Refresh</span>
    </button>
  );

  return (
    <AppShell title={config.title} subtitle={config.subtitle} actions={refresh}>
      <section className="hero">
        <div>
          <h2>Welcome back, {user.full_name || user.username}</h2>
          <p>{config.intro}</p>
        </div>
        <span className="hero-date"><i className="bi bi-calendar3" aria-hidden="true" /> {today}</span>
      </section>

      <Alert>{error}</Alert>
      {loading && !data && <LoadingBlock text="Loading dashboard..." />}

      {data && isAdmin && (
        <>
          <section>
            <h2 className="section-title">Hospital Statistics</h2>
            <p className="section-sub">Overall system performance and activity{stamp ? ` · updated ${stamp.toLocaleTimeString()}` : ""}</p>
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
              <StatCard icon="bi-wallet2" label="Total Payments Received" value={formatCurrency(data.total_payments_received)} hint="Sum of recorded payments" />
              <StatCard icon="bi-receipt" label="Outstanding Balance" value={formatCurrency(data.outstanding_balance)} hint="Remaining balances on non-cancelled invoices" />
            </div>
          </section>
        </>
      )}

      {data && !isAdmin && (
        <section>
          {config.heading && <h2 className="section-title">{config.heading}</h2>}
          <p className="section-sub">Counts come from the dashboard API for your role.</p>
          <div className="grid grid-stats">
            {config.metrics.map((metric) => (
              <StatCard key={metric.field} icon={metric.icon} label={metric.label} value={formatNumber(data[metric.field] ?? 0)} />
            ))}
          </div>
          {config.summary && (
            <div className="card" style={{ marginTop: 16 }}>
              <div className="card-head"><div><h2>Workload Summary</h2><p>Your current laboratory workload.</p></div></div>
              {config.metrics.map((metric) => (
                <div className="summary-row" key={metric.field}><span>{metric.label}</span><strong>{formatNumber(data[metric.field] ?? 0)}</strong></div>
              ))}
            </div>
          )}
        </section>
      )}
    </AppShell>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  if (user.role === ROLES.PRINTING) return <PrintingPage />;
  const config = [ROLES.LAB_ASSISTANT, ROLES.PATHOLOGIST].includes(user.role) ? labConfig(user.role) : DASHBOARDS[user.role];
  if (!config) {
    return (
      <AppShell title="Dashboard">
        <Alert type="warning">No dashboard is configured for the role "{user.role}". Contact your administrator.</Alert>
      </AppShell>
    );
  }
  return <DashboardView key={user.role} config={config} user={user} />;
}
