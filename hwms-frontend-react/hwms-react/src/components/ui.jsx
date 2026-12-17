import { cloneElement, isValidElement, useEffect, useId, useReducer, useRef } from "react";

// Registry of mounted tab panels, keyed by Tabs idPrefix -> Set<tabKey>.
// Lets Tabs emit aria-controls only for panels that actually exist.
const panelRegistry = new Map();
const panelSubs = new Set();
function emitPanels() { panelSubs.forEach((fn) => fn()); }
function registerPanel(prefix, key) {
  let set = panelRegistry.get(prefix);
  if (!set) { set = new Set(); panelRegistry.set(prefix, set); }
  if (!set.has(key)) { set.add(key); emitPanels(); }
}
function unregisterPanel(prefix, key) {
  const set = panelRegistry.get(prefix);
  if (set && set.delete(key)) {
    if (!set.size) panelRegistry.delete(prefix);
    emitPanels();
  }
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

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
  Routine: "neutral",
  Urgent: "warning",
  STAT: "danger",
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
  Dispensed: "success",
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

// Wraps a tab panel; pair with <Tabs idPrefix="..."> so IDs line up.
// Only render the active tab's panel (conditional rendering is expected).
export function TabPanel({ prefix, tabKey, children, className }) {
  useEffect(() => {
    registerPanel(prefix, tabKey);
    return () => unregisterPanel(prefix, tabKey);
  }, [prefix, tabKey]);
  return (
    <div
      role="tabpanel"
      id={`${prefix}-panel-${tabKey}`}
      aria-labelledby={`${prefix}-tab-${tabKey}`}
      tabIndex={0}
      className={className}
    >
      {children}
    </div>
  );
}

export function Tabs({ tabs, active, onChange, idPrefix }) {
  const baseId = useId();
  const prefix = idPrefix || baseId;
  const btnRefs = useRef([]);
  const [, bumpPanels] = useReducer((x) => x + 1, 0);
  useEffect(() => {
    panelSubs.add(bumpPanels);
    return () => panelSubs.delete(bumpPanels);
  }, []);

  function onTabKeyDown(event, index) {
    const last = tabs.length - 1;
    let next = null;
    if (event.key === "ArrowRight") next = index === last ? 0 : index + 1;
    else if (event.key === "ArrowLeft") next = index === 0 ? last : index - 1;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = last;
    if (next === null) return;
    event.preventDefault();
    const tab = tabs[next];
    if (tab.disabled) return;
    onChange(tab.key);
    btnRefs.current[next]?.focus();
  }

  return (
    <div className="tabs" role="tablist">
      {tabs.map((tab, index) => {
        const isSelected = tab.key === active;
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            id={`${prefix}-tab-${tab.key}`}
            aria-selected={isSelected}
            aria-controls={idPrefix && panelRegistry.get(prefix)?.has(tab.key) ? `${prefix}-panel-${tab.key}` : undefined}
            tabIndex={isSelected ? 0 : -1}
            className={`tab-btn${isSelected ? " active" : ""}`}
            onClick={() => onChange(tab.key)}
            onKeyDown={(e) => onTabKeyDown(e, index)}
            ref={(el) => { btnRefs.current[index] = el; }}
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
  const onCloseRef = useRef(onClose);
  const busyRef = useRef(busy);
  const openerRef = useRef(null);
  const initialInnerFocusRef = useRef(null);

  // Capture the active trigger element before React commits any child autoFocus.
  if (openerRef.current === null && typeof document !== "undefined") {
    openerRef.current = document.activeElement;
  }

  useEffect(() => {
    onCloseRef.current = onClose;
    busyRef.current = busy;
  });

  useEffect(() => {
    const root = ref.current;
    if (root && root.contains(document.activeElement) && document.activeElement !== root) {
      initialInnerFocusRef.current = document.activeElement;
    }
    const previous =
      openerRef.current && (!root || !root.contains(openerRef.current))
        ? openerRef.current
        : document.activeElement;

    const onKey = (event) => {
      if (event.key === "Escape") {
        if (!busyRef.current) onCloseRef.current?.();
        return;
      }
      if (event.key !== "Tab") return;
      const currentRoot = ref.current;
      if (!currentRoot) return;
      const items = Array.from(currentRoot.querySelectorAll(FOCUSABLE)).filter(
        (el) => !el.closest("[hidden], [inert], [aria-hidden='true']"),
      );
      if (items.length === 0) {
        event.preventDefault();
        currentRoot.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey) {
        if (active === first || !currentRoot.contains(active)) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last || !currentRoot.contains(active)) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKey);
    document.body.classList.add("no-scroll");

    // Assign initial focus only once on open; preserve any child that claimed autoFocus.
    if (root && (!root.contains(document.activeElement) || document.activeElement === root)) {
      const preferred =
        (initialInnerFocusRef.current && root.contains(initialInnerFocusRef.current)
          ? initialInnerFocusRef.current
          : null) ||
        root.querySelector(`.modal-body ${FOCUSABLE}`) ||
        root.querySelector(FOCUSABLE) ||
        root;
      preferred?.focus();
    }

    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.classList.remove("no-scroll");
      if (previous && previous.isConnected && typeof previous.focus === "function") {
        previous.focus();
      }
    };
  }, []);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busyRef.current) onCloseRef.current?.();
      }}
    >
      <div className={`modal modal-${size}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref}>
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
  const autoId = useId();
  const inputId = htmlFor || (isValidElement(children) && children.props.id) || autoId;
  const errorId = `${inputId}-error`;
  const hintId = `${inputId}-hint`;
  const describedBy = [
    error ? errorId : null,
    hint ? hintId : null,
    isValidElement(children) ? children.props["aria-describedby"] : null,
  ].filter(Boolean).join(" ") || undefined;

  const control = isValidElement(children)
    ? cloneElement(children, {
        id: inputId,
        // aria-required (not native `required`) preserves existing custom
        // submit/validation behavior while exposing the state to AT.
        "aria-required": required ? "true" : children.props["aria-required"],
        "aria-invalid": error ? "true" : children.props["aria-invalid"],
        "aria-describedby": describedBy,
      })
    : children;

  return (
    <div className="field">
      <label htmlFor={inputId}>
        {label}
        {required && <span className="req-star" aria-hidden="true"> *</span>}
      </label>
      {control}
      {error && <span className="field-error" id={errorId} role="alert">{error}</span>}
      {hint && <small className="field-hint" id={hintId}>{hint}</small>}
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
        <button type="button" className="btn btn-light btn-sm" disabled={page <= 1} onClick={() => onPage(page - 1)}><i className="bi bi-chevron-left" aria-hidden="true" /> Previous</button>
        <span role="status" aria-current="page">Page {page} of {pages}</span>
        <button type="button" className="btn btn-light btn-sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next <i className="bi bi-chevron-right" aria-hidden="true" /></button>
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
