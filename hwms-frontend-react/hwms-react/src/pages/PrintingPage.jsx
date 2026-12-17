import { useCallback, useEffect, useMemo, useState } from "react";
import { api, fetchAll } from "../api/client";
import { useAuth } from "../auth/AuthContext";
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
import { allowedVisitTransitions, APP_NAME, APP_SUBTITLE } from "../config";
import { formatDateTime, formatDecimal } from "../lib/format";

export function PrintVisitSlipModal({ visit, onClose, onCompleted }) {
  const { user } = useAuth();
  const [slip, setSlip] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [confirmComplete, setConfirmComplete] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");
    api(`/visits/${encodeURIComponent(visit.visit_id)}/slip`)
      .then((data) => {
        if (!cancelled) setSlip(data || null);
      })
      .catch((e) => {
        if (!cancelled && !e.redirecting) setError(e.message || "Unable to load printable visit slip.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [visit.visit_id]);

  const effectiveVisit = slip?.visit || visit;
  const history = Array.isArray(slip?.history) ? slip.history : [];
  const prescriptions = Array.isArray(slip?.prescriptions) ? slip.prescriptions : [];
  const labInvestigations = Array.isArray(slip?.lab_investigations) ? slip.lab_investigations : [];
  const doctorNotes = slip?.doctor_notes || null;
  const hasAnyNotes = Boolean(
    doctorNotes &&
      (doctorNotes.diagnosis ||
        doctorNotes.treatment_plan ||
        doctorNotes.follow_up_notes ||
        doctorNotes.prescription_notes),
  );

  const roleAllowsComplete = user?.role
    ? allowedVisitTransitions(effectiveVisit.status, user.role).includes("Completed")
    : effectiveVisit.status !== "Completed";
  const hasOutstandingWork = Boolean(slip?.has_outstanding_work);

  async function markCompleted() {
    setBusy(true);
    setError("");
    try {
      await api(`/patients/visits/${encodeURIComponent(effectiveVisit.visit_id)}/status`, {
        method: "PATCH",
        body: { status: "Completed", reason: "Documents printed and dispatched" },
      });
      setConfirmComplete(false);
      await onCompleted(`Visit ${effectiveVisit.visit_id} marked Completed.`);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Print Slip — ${effectiveVisit.visit_id}`}
      subtitle={`${effectiveVisit.patient_name} (${effectiveVisit.patient_business_id})`}
      size="xl"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Close</button>
          <button type="button" className="btn btn-light" onClick={() => window.print()} disabled={loading}>
            <i className="bi bi-printer" /> Print Visit Slip
          </button>
          {roleAllowsComplete && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setConfirmComplete(true)}
              disabled={busy || loading || hasOutstandingWork}
              title={hasOutstandingWork ? (slip?.outstanding_summary || "Outstanding clinical orders remain") : undefined}
            >
              <i className="bi bi-check2-circle" /> Mark Completed
            </button>
          )}
        </>
      }
    >
      <div className="no-print">
        <Alert>{error}</Alert>
        {hasOutstandingWork && (
          <Alert type="warning">
            <strong>Cannot complete visit yet:</strong> {slip.outstanding_summary}
          </Alert>
        )}
      </div>

      <div className="print-sheet">
        <div className="print-header">
          <div>
            <h2 style={{ fontSize: 19 }}>{APP_NAME} — {APP_SUBTITLE}</h2>
            <p className="cell-sub">Patient Visit Clinical Summary &amp; Dispatch Slip</p>
          </div>
          <div style={{ textAlign: "right" }}>
            <strong style={{ fontSize: 15 }}>Visit ID: {effectiveVisit.visit_id}</strong>
            <span className="cell-sub">Patient ID: {effectiveVisit.patient_business_id}</span>
            <span className="cell-sub">Printed: {formatDateTime(new Date().toISOString())}</span>
          </div>
        </div>

        <dl className="detail-list print-meta-grid" style={{ marginBottom: 18 }}>
          <div><dt>Patient Name</dt><dd>{effectiveVisit.patient_name}</dd></div>
          <div><dt>Patient ID</dt><dd>{effectiveVisit.patient_business_id}</dd></div>
          <div><dt>Visit ID</dt><dd>{effectiveVisit.visit_id}</dd></div>
          <div><dt>Assigned Doctor</dt><dd>{effectiveVisit.doctor_name || `Doctor #${effectiveVisit.doctor_id}`}</dd></div>
          <div><dt>Priority</dt><dd><StatusBadge value={effectiveVisit.priority} /></dd></div>
          <div><dt>Current Stage</dt><dd><StatusBadge value={effectiveVisit.status} /></dd></div>
          <div><dt>Visit Created</dt><dd>{formatDateTime(effectiveVisit.created_at)}</dd></div>
        </dl>

        {loading ? (
          <LoadingBlock text="Loading visit prescriptions, laboratory orders, and timeline..." />
        ) : (
          <>
            <section className="print-section" aria-labelledby="slip-rx-heading">
              <div className="print-section-head">
                <h3 id="slip-rx-heading" className="section-title">Doctor&apos;s Prescriptions</h3>
              </div>
              {prescriptions.length === 0 ? (
                <p className="print-empty-note">No medications prescribed</p>
              ) : (
                <div className="table-wrap" role="region" aria-label="Doctor's prescriptions" tabIndex={0}>
                  <table className="table-compact" aria-label="Doctor's prescriptions">
                    <thead>
                      <tr>
                        <th scope="col">Medication</th>
                        <th scope="col">Strength</th>
                        <th scope="col">Dosage</th>
                        <th scope="col">Route</th>
                        <th scope="col">Frequency</th>
                        <th scope="col">Duration</th>
                        <th scope="col">Quantity</th>
                        <th scope="col">Instructions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {prescriptions.map((item) => (
                        <tr key={item.item_id}>
                          <th scope="row" className="cell-strong">{item.medication_name}</th>
                          <td>{item.strength || "—"}</td>
                          <td>{item.dosage}</td>
                          <td>{item.route || "—"}</td>
                          <td>{item.frequency}</td>
                          <td>{item.duration_days ? `${item.duration_days} days` : "—"}</td>
                          <td className="cell-strong">{formatDecimal(item.quantity)} {item.unit_of_measure}</td>
                          <td>{item.instructions || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="print-section" aria-labelledby="slip-lab-heading">
              <div className="print-section-head">
                <h3 id="slip-lab-heading" className="section-title">Laboratory Investigations</h3>
              </div>
              {labInvestigations.length === 0 ? (
                <p className="print-empty-note">No laboratory investigations ordered</p>
              ) : (
                <div className="table-wrap" role="region" aria-label="Laboratory investigations" tabIndex={0}>
                  <table className="table-compact" aria-label="Laboratory investigations">
                    <thead>
                      <tr>
                        <th scope="col">Test name</th>
                        <th scope="col">Priority</th>
                        <th scope="col">Instructions</th>
                        <th scope="col">Order date/time</th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {labInvestigations.map((lab) => (
                        <tr key={lab.item_id}>
                          <th scope="row" className="cell-strong">
                            {lab.test_name}
                            {lab.test_code ? <span className="cell-sub">{lab.test_code}</span> : null}
                          </th>
                          <td><StatusBadge value={lab.priority} /></td>
                          <td>{lab.instructions || "—"}</td>
                          <td>{formatDateTime(lab.ordered_at)}</td>
                          <td><StatusBadge value={lab.status} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {hasAnyNotes && (
              <section className="print-section" aria-labelledby="slip-notes-heading">
                <div className="print-section-head">
                  <h3 id="slip-notes-heading" className="section-title">Doctor&apos;s Notes</h3>
                </div>
                <div className="print-notes-box">
                  {doctorNotes.diagnosis && (
                    <div><strong>Diagnosis:</strong> {doctorNotes.diagnosis}</div>
                  )}
                  {doctorNotes.treatment_plan && (
                    <div><strong>Treatment Plan:</strong> {doctorNotes.treatment_plan}</div>
                  )}
                  {doctorNotes.follow_up_notes && (
                    <div><strong>Consultation &amp; Follow-up Instructions:</strong> {doctorNotes.follow_up_notes}</div>
                  )}
                  {doctorNotes.prescription_notes && (
                    <div><strong>Prescription Remarks:</strong> {doctorNotes.prescription_notes}</div>
                  )}
                </div>
              </section>
            )}

            <section className="print-section" aria-labelledby="slip-timeline-heading">
              <div className="print-section-head">
                <h3 id="slip-timeline-heading" className="section-title">Visit Stage Timeline</h3>
              </div>
              {history.length === 0 ? (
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
            </section>
          </>
        )}
      </div>

      {confirmComplete && (
        <ConfirmDialog
          title="Complete Visit?"
          message={`Mark visit ${effectiveVisit.visit_id} for ${effectiveVisit.patient_name} as Completed?`}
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
