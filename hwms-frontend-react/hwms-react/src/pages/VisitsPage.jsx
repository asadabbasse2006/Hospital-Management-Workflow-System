import { useCallback, useEffect, useMemo, useState } from "react";
import { api, buildQuery, fetchAll } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import AppShell from "../components/AppShell";
import { useToast } from "../components/Toast";
import {
  Alert,
  EmptyState,
  Field,
  IconButton,
  LoadingBlock,
  Modal,
  Pagination,
  Spinner,
  StatCard,
  StatusBadge,
} from "../components/ui";
import { allowedVisitTransitions, ROLES } from "../config";
import { formatDateTime } from "../lib/format";

const PAGE_SIZE = 15;
const ALL_VISIT_STATUSES = [
  "Receptionist",
  "Visits",
  "With Doctor",
  "Lab Tests",
  "Pharmacy",
  "Printing",
  "Completed",
];

const ROLE_STAGE_STATUSES = {
  [ROLES.LAB_ASSISTANT]: ["Lab Tests"],
  [ROLES.PATHOLOGIST]: ["Lab Tests"],
  [ROLES.PHARMACY]: ["Pharmacy"],
  [ROLES.PRINTING]: ["Printing"],
};

function VisitDetailModal({ visit, onClose }) {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    setLoading(true);
    setError("");
    api(`/visits/${encodeURIComponent(visit.visit_id)}/history`)
      .then((rows) => setHistory(Array.isArray(rows) ? rows : []))
      .catch((e) => { if (!e.redirecting) setError(e.message); })
      .finally(() => setLoading(false));
  }, [visit.visit_id]);

  return (
    <Modal
      title={`Visit ${visit.visit_id}`}
      subtitle={`${visit.patient_name} (${visit.patient_business_id})`}
      size="lg"
      onClose={onClose}
      footer={<button type="button" className="btn btn-primary" onClick={onClose}>Close</button>}
    >
      <dl className="detail-list">
        <div><dt>Status</dt><dd><StatusBadge value={visit.status} /></dd></div>
        <div><dt>Priority</dt><dd><StatusBadge value={visit.priority} /></dd></div>
        <div><dt>Assigned Doctor</dt><dd>{visit.doctor_name}</dd></div>
        <div><dt>Created</dt><dd>{formatDateTime(visit.created_at)}</dd></div>
        <div><dt>Last Updated</dt><dd>{formatDateTime(visit.updated_at)}</dd></div>
        <div><dt>Closed At</dt><dd>{formatDateTime(visit.closed_at)}</dd></div>
      </dl>

      <div style={{ marginTop: 8 }}>
        <h3 className="section-title" style={{ marginBottom: 10 }}>Workflow Transition History</h3>
        <Alert>{error}</Alert>
        {loading ? (
          <LoadingBlock text="Loading status history..." />
        ) : history.length === 0 ? (
          <p className="cell-sub">No transition history recorded.</p>
        ) : (
          <div className="timeline">
            {history.map((item) => (
              <div key={item.id} className="timeline-item">
                <div>
                  <strong>{item.from_status} &rarr; {item.to_status}</strong>
                  <span className="cell-sub">
                    By {item.changed_by_name}
                    {item.reason ? ` · ${item.reason}` : ""}
                  </span>
                </div>
                <span className="cell-sub">{formatDateTime(item.changed_at)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

function TransitionModal({ visit, options, onClose, onSaved }) {
  const [target, setTarget] = useState(options[0] || "");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    if (!target) return setError("Select a target status.");
    setBusy(true);
    setError("");
    try {
      await api(`/patients/visits/${encodeURIComponent(visit.visit_id)}/status`, {
        method: "PATCH",
        body: { status: target, reason: reason.trim() || null },
      });
      await onSaved(`Visit ${visit.visit_id} moved to ${target}.`);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Move Visit Stage"
      subtitle={`${visit.visit_id} · Current stage: ${visit.status}`}
      size="sm"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="visit-transition-form" className="btn btn-primary" disabled={busy}>
            {busy && <Spinner small />} Update Stage
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <form id="visit-transition-form" onSubmit={submit} noValidate>
        <Field label="Target stage" htmlFor="vt-target" required>
          <select id="vt-target" className="select" value={target} onChange={(e) => setTarget(e.target.value)}>
            {options.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
          </select>
        </Field>
        <Field label="Reason (optional)" htmlFor="vt-reason">
          <textarea
            id="vt-reason"
            className="textarea"
            rows={3}
            placeholder="Reason or handoff note..."
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}

export default function VisitsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [visits, setVisits] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState({ q: "", status: "", priority: "", doctor_id: "" });
  const [page, setPage] = useState(1);
  const [detailVisit, setDetailVisit] = useState(null);
  const [transitionVisit, setTransitionVisit] = useState(null);

  const canFilterDoctors = [ROLES.ADMIN, ROLES.RECEPTIONIST].includes(user.role);
  const statusChoices = ROLE_STAGE_STATUSES[user.role] || ALL_VISIT_STATUSES;

  const load = useCallback(async () => {
    setError("");
    try {
      const qs = buildQuery({
        status: filters.status,
        priority: filters.priority,
        doctor_id: filters.doctor_id,
      });
      const data = await fetchAll(`/visits${qs}`);
      setVisits(data);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [filters.status, filters.priority, filters.doctor_id]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (canFilterDoctors) {
      fetchAll("/doctors").then(setDoctors).catch(() => {});
    }
  }, [canFilterDoctors]);

  const filtered = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    return visits.filter((v) => {
      if (!q) return true;
      return `${v.visit_id} ${v.patient_name} ${v.patient_business_id} ${v.doctor_name}`.toLowerCase().includes(q);
    });
  }, [visits, filters.q]);

  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const emergencyCount = filtered.filter((v) => v.priority === "Emergency" && v.status !== "Completed").length;
  const activeCount = filtered.filter((v) => v.status !== "Completed").length;

  return (
    <AppShell
      title="Visits & Workflow Tracking"
      subtitle="Monitor authorized visits and transition stages"
      actions={
        <button type="button" className="btn btn-light" onClick={() => { setLoading(true); load(); }} disabled={loading}>
          <i className="bi bi-arrow-clockwise" aria-hidden="true" /> Refresh
        </button>
      }
    >
      <Alert>{error}</Alert>

      <div className="grid grid-stats">
        <StatCard icon="bi-clipboard2-pulse" label="Loaded Visits" value={filtered.length} />
        <StatCard icon="bi-activity" label="Active (Non-completed)" value={activeCount} />
        <StatCard icon="bi-exclamation-triangle" label="Active Emergency" value={emergencyCount} tone={emergencyCount > 0 ? "danger" : undefined} />
      </div>

      <section className="card">
        <div className="toolbar">
          <div className="input-icon">
            <i className="bi bi-search" />
            <input
              className="input"
              placeholder="Search visit ID, patient, or doctor"
              aria-label="Search visits"
              value={filters.q}
              onChange={(e) => { setFilters((f) => ({ ...f, q: e.target.value })); setPage(1); }}
            />
          </div>
          <select
            className="select"
            aria-label="Filter by stage"
            value={filters.status}
            onChange={(e) => { setFilters((f) => ({ ...f, status: e.target.value })); setPage(1); }}
          >
            <option value="">All accessible stages</option>
            {statusChoices.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
          <select
            className="select"
            aria-label="Filter by priority"
            value={filters.priority}
            onChange={(e) => { setFilters((f) => ({ ...f, priority: e.target.value })); setPage(1); }}
          >
            <option value="">All priorities</option>
            <option value="Emergency">Emergency</option>
            <option value="Normal">Normal</option>
          </select>
          {canFilterDoctors && (
            <select
              className="select"
              aria-label="Filter by doctor"
              value={filters.doctor_id}
              onChange={(e) => { setFilters((f) => ({ ...f, doctor_id: e.target.value })); setPage(1); }}
            >
              <option value="">All doctors</option>
              {doctors.map((d) => <option key={d.user_id} value={d.user_id}>{d.full_name}</option>)}
            </select>
          )}
        </div>

        {loading ? (
          <LoadingBlock text="Loading visits..." />
        ) : pageRows.length === 0 ? (
          <EmptyState icon="bi-clipboard2-x" title="No visits found">
            No visits match your current stage or filter criteria.
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Visit ID</th>
                  <th>Patient</th>
                  <th>Doctor</th>
                  <th>Priority</th>
                  <th>Stage</th>
                  <th>Created</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((v) => {
                  const targets = allowedVisitTransitions(v.status, user.role);
                  return (
                    <tr key={v.visit_id}>
                      <td className="cell-strong">{v.visit_id}</td>
                      <td>
                        <span className="cell-strong">{v.patient_name}</span>
                        <span className="cell-sub">{v.patient_business_id}</span>
                      </td>
                      <td>{v.doctor_name}</td>
                      <td><StatusBadge value={v.priority} /></td>
                      <td><StatusBadge value={v.status} /></td>
                      <td>{formatDateTime(v.created_at)}</td>
                      <td>
                        <div className="row-actions">
                          <IconButton icon="bi-clock-history" title="View details & history" onClick={() => setDetailVisit(v)} />
                          {targets.length > 0 && (
                            <IconButton
                              icon="bi-arrow-left-right"
                              title="Move visit stage"
                              onClick={() => setTransitionVisit({ visit: v, options: targets })}
                            />
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {!loading && <Pagination page={page} pageSize={PAGE_SIZE} total={filtered.length} onPage={setPage} />}
      </section>

      {detailVisit && (
        <VisitDetailModal visit={detailVisit} onClose={() => setDetailVisit(null)} />
      )}

      {transitionVisit && (
        <TransitionModal
          visit={transitionVisit.visit}
          options={transitionVisit.options}
          onClose={() => setTransitionVisit(null)}
          onSaved={async (msg) => {
            setTransitionVisit(null);
            toast.success(msg);
            await load();
          }}
        />
      )}
    </AppShell>
  );
}

