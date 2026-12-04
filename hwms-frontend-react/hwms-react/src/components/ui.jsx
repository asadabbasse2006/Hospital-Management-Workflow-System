import { useEffect, useRef } from "react";

export function Alert({ type = "danger", children, onClose }) {
  if (!children) return null;
  return (
    <div className={`alert alert-${type}`} role={type === "danger" ? "alert" : "status"}>
      <i className={`bi ${type === "success" ? "bi-check-circle" : type === "warning" ? "bi-exclamation-triangle" : type === "info" ? "bi-info-circle" : "bi-exclamation-octagon"}`} aria-hidden="true" />
      <div className="alert-body">{children}</div>
      {onClose && <button type="button" className="alert-close" onClick={onClose} aria-label="Dismiss"><i className="bi bi-x-lg" /></button>}
    </div>
  );
}

export function Spinner({ label = "Loading", small = false }) {
  return <span className={`spinner${small ? " spinner-sm" : ""}`} role="status" aria-label={label} />;
}

export function LoadingBlock({ text = "Loading..." }) {
  return <div className="loading-block"><Spinner /> <span>{text}</span></div>;
}

export function EmptyState({ icon = "bi-inbox", title, children, action }) {
  return (
    <div className="empty-state">
      <i className={`bi ${icon}`} aria-hidden="true" />
      <h3>{title}</h3>
      {children && <p>{children}</p>}
      {action && <div className="empty-action">{action}</div>}
    </div>
  );
}

const TONES = {
  // General & Staff
  Active: "info",
  Inactive: "neutral",
  Draft: "neutral",
  // Visits
  Receptionist: "warning",
  Visits: "warning",
  "With Doctor": "info",
  "Lab Tests": "warning",
  Pharmacy: "info",
  Printing: "info",
  Completed: "success",
  // Priorities
  Emergency: "danger",
  Normal: "neutral",
  // Appointments
  Pending: "warning",
  Booked: "info",
  Arrived: "success",
  // Laboratory
  Ordered: "warning",
  "Specimen Collected": "info",
  "Pending Verification": "warning",
  "Reverification Requested": "danger",
  Finalized: "success",
  "Correction Requested": "danger",
  Requested: "warning",
  Rejected: "danger",
  Cancelled: "neutral",
  // Pharmacy
  Issued: "info",
  "Partially Dispensed": "warning",
  "Partially Received": "warning",
  Received: "success",
  "Low Stock": "danger",
  "Near Expiry": "warning",
  // Billing
  Unpaid: "danger",
  "Partially Paid": "warning",
  Paid: "success",
  // Audit
  success: "success",
  failure: "danger",
  denied: "warning",
  Waiting: "warning",
};

export function StatusBadge({ value, tone }) {
  if (!value) return <span className="badge badge-neutral">—</span>;
  return <span className={`badge badge-${tone || TONES[value] || "neutral"}`}>{value}</span>;
}

export function StatCard({ icon, label, value, hint, tone }) {
  return (
    <div className={`stat-card card${tone ? ` stat-tone-${tone}` : ""}`}>
      <span className="stat-icon"><i className={`bi ${icon}`} aria-hidden="true" /></span>
      <div className="stat-body">
        <span className="stat-label">{label}</span>
        <strong className="stat-value">{value}</strong>
        {hint && <small className="stat-hint">{hint}</small>}
      </div>
    </div>
  );
}

export function Tabs({ tabs, active, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {tabs.map((tab) => {
        const isSelected = tab.key === active;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={isSelected}
            className={`tab-btn${isSelected ? " active" : ""}`}
            onClick={() => onChange(tab.key)}
          >
            {tab.icon && <i className={`bi ${tab.icon}`} aria-hidden="true" />}
            <span>{tab.label}</span>
            {tab.badge !== undefined && tab.badge !== null && (
              <span className="tab-count">{tab.badge}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function Modal({ title, subtitle, onClose, busy = false, children, footer, size = "md" }) {
  const ref = useRef(null);
  useEffect(() => {
    const onKey = (event) => { if (event.key === "Escape" && !busy) onClose(); };
    document.addEventListener("keydown", onKey);
    document.body.classList.add("no-scroll");
    const first = ref.current?.querySelector("input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button.btn-primary");
    first?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.classList.remove("no-scroll");
    };
  }, [busy, onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className={`modal modal-${size}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <header className="modal-header">
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button type="button" className="icon-btn" onClick={onClose} disabled={busy} aria-label="Close"><i className="bi bi-x-lg" /></button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-footer">{footer}</footer>}
      </div>
    </div>
  );
}

export function ConfirmDialog({ title, message, confirmLabel = "Confirm", busy, error, onConfirm, onCancel, danger = false }) {
  return (
    <Modal
      title={title}
      onClose={onCancel}
      busy={busy}
      size="sm"
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="button" className={`btn ${danger ? "btn-danger" : "btn-primary"}`} onClick={onConfirm} disabled={busy}>
            {busy ? <Spinner small /> : null} {confirmLabel}
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <p className="confirm-message">{message}</p>
    </Modal>
  );
}

export function Field({ label, htmlFor, hint, error, required, children }) {
  return (
    <div className="field">
      <label htmlFor={htmlFor}>
        {label}
        {required && <span className="req-star" aria-hidden="true"> *</span>}
      </label>
      {children}
      {error && <span className="field-error">{error}</span>}
      {hint && <small className="field-hint">{hint}</small>}
    </div>
  );
}

export function Pagination({ page, pageSize, total, onPage }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);
  return (
    <div className="table-footer">
      <span>{total === 0 ? "No records" : `Showing ${start}–${end} of ${total}`}</span>
      <div className="pager">
        <button type="button" className="btn btn-light btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}><i className="bi bi-chevron-left" /> Previous</button>
        <span>Page {page} of {pages}</span>
        <button type="button" className="btn btn-light btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next <i className="bi bi-chevron-right" /></button>
      </div>
    </div>
  );
}

export function IconButton({ icon, title, onClick, tone, disabled }) {
  return (
    <button type="button" className={`icon-btn${tone === "danger" ? " icon-btn-danger" : ""}`} title={title} aria-label={title} onClick={onClick} disabled={disabled}>
      <i className={`bi ${icon}`} aria-hidden="true" />
    </button>
  );
}
