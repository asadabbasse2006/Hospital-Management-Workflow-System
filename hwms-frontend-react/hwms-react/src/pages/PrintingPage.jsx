import { useCallback, useEffect, useMemo, useState } from "react";
import { api, fetchAll } from "../api/client";
import AppShell from "../components/AppShell";
import { useToast } from "../components/Toast";
import {
  Alert,
  ConfirmDialog,
  EmptyState,
  IconButton,
  LoadingBlock,
  Modal,
  StatCard,
  StatusBadge,
} from "../components/ui";
import { APP_NAME, APP_SUBTITLE } from "../config";
import { formatDateTime } from "../lib/format";

function PrintVisitSlipModal({ visit, onClose, onCompleted }) {
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [confirmComplete, setConfirmComplete] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setLoading(true);
    setError("");
    api(`/visits/${encodeURIComponent(visit.visit_id)}/history`)
      .then((rows) => setHistory(Array.isArray(rows) ? rows : []))
      .catch((e) => { if (!e.redirecting) setError(e.message); })
      .finally(() => setLoading(false));
  }, [visit.visit_id]);

  async function markCompleted() {
    setBusy(true);
    setError("");
    try {
      await api(`/patients/visits/${encodeURIComponent(visit.visit_id)}/status`, {
        method: "PATCH",
        body: { status: "Completed", reason: "Documents printed and dispatched" },
      });
      setConfirmComplete(false);
      await onCompleted(`Visit ${visit.visit_id} marked Completed.`);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Print Slip — ${visit.visit_id}`}
      subtitle={`${visit.patient_name} (${visit.patient_business_id})`}
      size="lg"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Close</button>
          <button type="button" className="btn btn-light" onClick={() => window.print()}>
            <i className="bi bi-printer" /> Print Visit Slip
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setConfirmComplete(true)} disabled={busy}>
            <i className="bi bi-check2-circle" /> Mark Completed
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>

      <div className="print-sheet">
        <div className="print-header">
          <div>
            <h2 style={{ fontSize: 19 }}>{APP_NAME} — {APP_SUBTITLE}</h2>
            <p className="cell-sub">Patient Visit Dispatch &amp; Printing Summary</p>
          </div>
          <div style={{ textAlign: "right" }}>
            <strong style={{ fontSize: 15 }}>{visit.visit_id}</strong>
            <span className="cell-sub">{formatDateTime(new Date().toISOString())}</span>
          </div>
        </div>

        <dl className="detail-list" style={{ marginBottom: 18 }}>
          <div><dt>Patient Name</dt><dd>{visit.patient_name}</dd></div>
          <div><dt>Patient ID</dt><dd>{visit.patient_business_id}</dd></div>
          <div><dt>Assigned Doctor</dt><dd>{visit.doctor_name || `Doctor #${visit.doctor_id}`}</dd></div>
          <div><dt>Priority</dt><dd><StatusBadge value={visit.priority} /></dd></div>
          <div><dt>Current Stage</dt><dd><StatusBadge value={visit.status} /></dd></div>
          <div><dt>Visit Created</dt><dd>{formatDateTime(visit.created_at)}</dd></div>
        </dl>

        <h3 className="section-title" style={{ marginBottom: 8 }}>Visit Stage Timeline</h3>
        {loading ? (
          <LoadingBlock text="Loading stage history..." />
        ) : history.length === 0 ? (
          <p className="cell-sub">No transition history available.</p>
        ) : (
          <div className="table-wrap" role="region" aria-label="Visit stage history" tabIndex={0}>
            <table className="table-compact" aria-label="Visit stage history">
              <thead>
                <tr><th scope="col">From</th><th scope="col">To</th><th scope="col">Staff</th><th scope="col">Reason</th><th scope="col">Time</th></tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id}>
                    <td>{h.from_status}</td>
                    <td className="cell-strong">{h.to_status}</td>
                    <td>{h.changed_by_name}</td>
                    <td>{h.reason || "—"}</td>
                    <td>{formatDateTime(h.changed_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {confirmComplete && (
        <ConfirmDialog
          title="Complete Visit?"
          message={`Mark visit ${visit.visit_id} for ${visit.patient_name} as Completed?`}
          confirmLabel="Mark Completed"
          busy={busy}
          error={error}
          onConfirm={markCompleted}
          onCancel={() => setConfirmComplete(false)}
        />
      )}
    </Modal>
  );
}

export default function PrintingPage() {
  const toast = useToast();
  const [queue, setQueue] = useState([]);
  const [visits, setVisits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [selectedVisit, setSelectedVisit] = useState(null);
  const [completeTarget, setCompleteTarget] = useState(null);
  const [completeBusy, setCompleteBusy] = useState(false);

  const load = useCallback(async () => {
    setError("");
    setLoading(true);
    try {
      const [q, v] = await Promise.all([
        api("/patients/visits/queue"),
        fetchAll("/visits"),
      ]);
      setQueue(Array.isArray(q) ? q : []);
      setVisits(Array.isArray(v) ? v : []);
    } catch (e) {
      if (!e.redirecting) setError(e.message || "Unable to load the printing queue.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const visitById = useMemo(() => new Map(visits.map((v) => [v.visit_id, v])), [visits]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return queue
      .map((item) => ({
        ...item,
        doctor_name: visitById.get(item.visit_id)?.doctor_name || `Doctor #${item.doctor_id}`,
      }))
      .filter((item) => {
        if (!q) return true;
        return `${item.visit_id} ${item.patient_name} ${item.patient_business_id} ${item.doctor_name}`.toLowerCase().includes(q);
      });
  }, [queue, visitById, query]);

  const emergencyCount = rows.filter((r) => r.priority === "Emergency").length;

  async function quickComplete() {
    if (!completeTarget) return;
    setCompleteBusy(true);
    try {
      await api(`/patients/visits/${encodeURIComponent(completeTarget.visit_id)}/status`, {
        method: "PATCH",
        body: { status: "Completed", reason: "Documents printed and handed over" },
      });
      toast.success(`Visit ${completeTarget.visit_id} completed.`);
      setCompleteTarget(null);
      await load();
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setCompleteBusy(false);
    }
  }

  return (
    <AppShell
      title="Printing Queue"
      subtitle="Report printing, visit dispatch slips, and completion"
      actions={
        <button type="button" className="btn btn-light" onClick={load} disabled={loading}>
          <i className="bi bi-arrow-clockwise" /> Refresh queue
        </button>
      }
    >
      <Alert>{error}</Alert>

      <Alert type="info">
        Visit queue and completion are active. Note: dedicated backend endpoints for Printing Assistants to fetch full prescription or lab report payloads (<code>app/modules/printing/router.py</code>) are not yet implemented in the backend.
      </Alert>

      <div className="grid grid-stats">
        <StatCard icon="bi-printer" label="Visits Ready for Printing" value={rows.length} />
        <StatCard icon="bi-exclamation-triangle" label="Emergency Priority" value={emergencyCount} tone={emergencyCount > 0 ? "danger" : undefined} />
      </div>

      <section className="card">
        <div className="toolbar">
          <div className="input-icon">
            <i className="bi bi-search" aria-hidden="true" />
            <input
              className="input"
              placeholder="Search visit ID, patient, or doctor"
              aria-label="Search printing queue"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>

        {loading ? (
          <LoadingBlock text="Loading printing queue..." />
        ) : rows.length === 0 ? (
          <EmptyState icon="bi-printer" title="No visits waiting for printing">
            Visits routed to the Printing stage by a Doctor or Pharmacy Assistant will appear here.
          </EmptyState>
        ) : (
          <div className="table-wrap" role="region" aria-label="Visits at Printing" tabIndex={0}>
            <table aria-label="Visits at Printing">
              <thead>
                <tr>
                  <th scope="col">Visit ID</th>
                  <th scope="col">Patient</th>
                  <th scope="col">Doctor</th>
                  <th scope="col">Priority</th>
                  <th scope="col">Stage</th>
                  <th scope="col">Created</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((v) => (
                  <tr key={v.visit_id}>
                    <th scope="row" className="cell-strong">{v.visit_id}</th>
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
                        <IconButton icon="bi-printer" title="Open printable slip" onClick={() => setSelectedVisit(v)} />
                        <IconButton icon="bi-check2-circle" title="Mark visit Completed" onClick={() => setCompleteTarget(v)} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selectedVisit && (
        <PrintVisitSlipModal
          visit={selectedVisit}
          onClose={() => setSelectedVisit(null)}
          onCompleted={async (msg) => {
            setSelectedVisit(null);
            toast.success(msg);
            await load();
          }}
        />
      )}

      {completeTarget && (
        <ConfirmDialog
          title="Complete Visit?"
          message={`Mark visit ${completeTarget.visit_id} (${completeTarget.patient_name}) as Completed?`}
          confirmLabel="Mark Completed"
          busy={completeBusy}
          onConfirm={quickComplete}
          onCancel={() => setCompleteTarget(null)}
        />
      )}
    </AppShell>
  );
}
