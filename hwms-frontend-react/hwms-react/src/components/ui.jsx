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

export function EmptyState({ icon = "bi-inbox", title, children }) {
  return (
    <div className="empty-state">
      <i className={`bi ${icon}`} aria-hidden="true" />
      <h3>{title}</h3>
      {children && <p>{children}</p>}
    </div>
  );
}

const TONES = {
  Active: "info", Booked: "info", Arrived: "info", "With Doctor": "info", "Lab Tests": "info", Pharmacy: "info", Printing: "info",
  Completed: "success", Pending: "warning", Waiting: "warning",
  Inactive: "neutral", Cancelled: "neutral", Emergency: "danger", Normal: "neutral",
};
export function StatusBadge({ value, tone }) {
  return <span className={`badge badge-${tone || TONES[value] || "neutral"}`}>{value}</span>;
}

export function StatCard({ icon, label, value, hint }) {
  return (
    <div className="stat-card card">
      <span className="stat-icon"><i className={`bi ${icon}`} aria-hidden="true" /></span>
      <div>
        <span className="stat-label">{label}</span>
        <strong className="stat-value">{value}</strong>
        {hint && <small className="stat-hint">{hint}</small>}
      </div>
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

export function Field({ label, htmlFor, hint, children }) {
  return (
    <div className="field">
      <label htmlFor={htmlFor}>{label}</label>
      {children}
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
