import { useCallback, useEffect, useMemo, useState } from "react";
import { api, fetchAll } from "../api/client";
import AppShell from "../components/AppShell";
import { useToast } from "../components/Toast";
import {
  Alert,
  ConfirmDialog,
  EmptyState,
  Field,
  IconButton,
  LoadingBlock,
  Modal,
  Spinner,
  StatCard,
  StatusBadge,
  Tabs,
} from "../components/ui";
import { formatCurrency, formatDateTime, formatWaitingTime } from "../lib/format";

const CLINICAL_FIELDS = [
  { name: "chief_complaint", label: "Chief complaint", placeholder: "What is the patient's main concern?" },
  { name: "history_of_present_illness", label: "History of present illness", placeholder: "Document the history of the current illness..." },
  { name: "examination_notes", label: "Examination notes", placeholder: "Record relevant examination findings..." },
  { name: "diagnosis", label: "Diagnosis", placeholder: "Enter the clinical diagnosis..." },
  { name: "treatment_plan", label: "Treatment plan", placeholder: "Document medication, procedures, and other treatment..." },
  { name: "follow_up_notes", label: "Follow-up notes", placeholder: "Document follow-up instructions..." },
];

const EMPTY_FORM = {
  chief_complaint: "",
  history_of_present_illness: "",
  examination_notes: "",
  diagnosis: "",
  treatment_plan: "",
  follow_up_notes: "",
};

const DOCTOR_STAGE_TARGETS = ["Lab Tests", "Pharmacy", "Printing"];

function LabOrderModal({ visitId, catalog, existingOrder, onClose, onSaved }) {
  const [selectedIds, setSelectedIds] = useState([]);
  const [search, setSearch] = useState("");
  const [clinicalNotes, setClinicalNotes] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const alreadyOrderedIds = useMemo(() => {
    if (!existingOrder) return new Set();
    return new Set(
      existingOrder.items
        .filter((i) => i.status !== "Cancelled")
        .map((i) => i.test_id),
    );
  }, [existingOrder]);

  const filteredTests = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.filter((t) => {
      if (!t.is_active) return false;
      if (alreadyOrderedIds.has(t.id)) return false;
      if (!q) return true;
      return `${t.code} ${t.name} ${t.category || ""} ${t.specimen_type}`.toLowerCase().includes(q);
    });
  }, [catalog, search, alreadyOrderedIds]);

  function toggleTest(id) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (selectedIds.length === 0) return setError("Select at least one laboratory test.");
    setBusy(true);
    try {
      if (existingOrder) {
        await api(`/laboratory/orders/${existingOrder.order_id}/items`, {
          method: "POST",
          body: { test_ids: selectedIds },
        });
        await onSaved("Tests added to laboratory order.");
      } else {
        await api("/laboratory/orders", {
          method: "POST",
          body: {
            visit_id: visitId,
            test_ids: selectedIds,
            clinical_notes: clinicalNotes.trim() || null,
          },
        });
        await onSaved("Laboratory order created.");
      }
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={existingOrder ? `Add Tests to ${existingOrder.order_code}` : "Create Laboratory Order"}
      subtitle={`Visit ${visitId}`}
      size="lg"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="lab-order-form" className="btn btn-primary" disabled={busy}>
            {busy && <Spinner small />} {existingOrder ? "Add selected tests" : "Submit lab order"}
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <form id="lab-order-form" onSubmit={submit} noValidate>
        <div className="toolbar">
          <div className="input-icon">
            <i className="bi bi-search" />
            <input
              className="input"
              placeholder="Search tests by code, name, category, or specimen"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <span className="badge badge-info">{selectedIds.length} selected</span>
        </div>

        <div className="picker" style={{ maxHeight: 260, marginBottom: 14 }}>
          {filteredTests.length === 0 ? (
            <div style={{ padding: 14 }} className="cell-sub">No matching tests available.</div>
          ) : (
            filteredTests.map((t) => {
              const checked = selectedIds.includes(t.id);
              return (
                <label
                  key={t.id}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    padding: "10px 14px",
                    borderBottom: "1px solid var(--line)",
                    cursor: "pointer",
                    background: checked ? "var(--primary-soft)" : "#fff",
                  }}
                >
                  <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <input type="checkbox" checked={checked} onChange={() => toggleTest(t.id)} />
                    <span>
                      <span className="cell-strong">{t.code} — {t.name}</span>
                      <span className="cell-sub">{t.specimen_type}{t.category ? ` · ${t.category}` : ""}{t.estimated_tat_minutes ? ` · TAT ${t.estimated_tat_minutes}m` : ""}</span>
                    </span>
                  </span>
                  <strong>{formatCurrency(t.fee)}</strong>
                </label>
              );
            })
          )}
        </div>

        {!existingOrder && (
          <Field label="Clinical notes for lab (optional)" htmlFor="lab-clinical-notes">
            <textarea
              id="lab-clinical-notes"
              className="textarea"
              rows={2}
              placeholder="Relevant clinical context for the laboratory..."
              value={clinicalNotes}
              onChange={(e) => setClinicalNotes(e.target.value)}
            />
          </Field>
        )}
      </form>
    </Modal>
  );
}

function CancelLabItemModal({ item, onClose, onSaved }) {
  const [reason, setReason] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (reason.trim().length < 3) return setError("Please enter a cancellation reason (at least 3 characters).");
    if (!confirmed) return setError("Confirm that the patient has agreed to cancel this test.");
    setBusy(true);
    try {
      await api(`/laboratory/items/${item.item_id}/cancel`, {
        method: "POST",
        body: { reason: reason.trim(), patient_confirmed: true },
      });
      await onSaved(`Cancelled test ${item.test_code}.`);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Cancel Ordered Test"
      subtitle={`${item.test_code} — ${item.test_name}`}
      size="sm"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Back</button>
          <button type="submit" form="cancel-lab-item-form" className="btn btn-danger" disabled={busy}>
            {busy && <Spinner small />} Cancel Test
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <form id="cancel-lab-item-form" onSubmit={submit} noValidate>
        <Field label="Cancellation reason" htmlFor="cli-reason" required>
          <textarea
            id="cli-reason"
            className="textarea"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
        <label className="checkbox-row">
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
          <span>Patient confirmed cancellation</span>
        </label>
      </form>
    </Modal>
  );
}

function LabReportModal({ reportId, onClose, onUpdated }) {
  const toast = useToast();
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [comment, setComment] = useState("");
  const [commentBusy, setCommentBusy] = useState(false);
  const [corrReason, setCorrReason] = useState("");
  const [corrBusy, setCorrBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setReport(await api(`/laboratory/reports/${reportId}`));
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [reportId]);

  useEffect(() => {
    load();
  }, [load]);

  async function submitComment(event) {
    event.preventDefault();
    if (!comment.trim()) return;
    setCommentBusy(true);
    setError("");
    try {
      const updated = await api(`/laboratory/reports/${reportId}/comments`, {
        method: "POST",
        body: { comment: comment.trim() },
      });
      setReport(updated);
      setComment("");
      toast.success("Comment added to report.");
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setCommentBusy(false);
    }
  }

  async function submitCorrection(event) {
    event.preventDefault();
    if (corrReason.trim().length < 3) {
      setError("Describe what needs correcting (at least 3 characters).");
      return;
    }
    setCorrBusy(true);
    setError("");
    try {
      await api(`/laboratory/reports/${reportId}/corrections`, {
        method: "POST",
        body: { reason: corrReason.trim() },
      });
      setCorrReason("");
      toast.success("Correction request submitted to Pathologist.");
      await load();
      await onUpdated?.();
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setCorrBusy(false);
    }
  }

  return (
    <Modal
      title={report ? `Lab Report ${report.report_code}` : "Laboratory Report"}
      subtitle={report ? `${report.patient_name} (${report.patient_id}) · Visit ${report.visit_id}` : ""}
      size="xl"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={() => window.print()}>
            <i className="bi bi-printer" /> Print
          </button>
          <button type="button" className="btn btn-primary" onClick={onClose}>Close</button>
        </>
      }
    >
      <Alert>{error}</Alert>
      {loading ? (
        <LoadingBlock text="Loading finalized laboratory report..." />
      ) : report && (
        <>
          <dl className="detail-list">
            <div><dt>Report Code</dt><dd>{report.report_code}</dd></div>
            <div><dt>Status</dt><dd><StatusBadge value={report.status} /></dd></div>
            <div><dt>Order Code</dt><dd>{report.order_code}</dd></div>
            <div><dt>Finalized At</dt><dd>{formatDateTime(report.finalized_at)}</dd></div>
          </dl>

          {report.open_correction && (
            <Alert type="warning">
              Open correction request: &ldquo;{report.open_correction.reason}&rdquo; ({report.open_correction.status})
            </Alert>
          )}

          {report.items.map((item) => (
            <div key={item.item_id} className="subcard">
              <div className="card-head" style={{ marginBottom: 8 }}>
                <div>
                  <strong>{item.test_code} — {item.test_name}</strong>
                  <span className="cell-sub">Specimen: {item.specimen_type} {item.sample_code ? `· Sample: ${item.sample_code}` : ""}</span>
                </div>
                <StatusBadge value={item.status} />
              </div>
              {item.results && item.results.length > 0 ? (
                <div className="table-wrap">
                  <table className="table-compact">
                    <thead>
                      <tr><th>Analyte</th><th>Value</th><th>Unit</th><th>Reference Range</th><th>Flag</th><th>Notes</th></tr>
                    </thead>
                    <tbody>
                      {item.results.map((r) => (
                        <tr key={r.id}>
                          <td className="cell-strong">{r.analyte_name} <span className="cell-sub">{r.analyte_code}</span></td>
                          <td className="cell-strong">{r.result_value}</td>
                          <td>{r.unit || "—"}</td>
                          <td>{r.reference_range || "—"}</td>
                          <td>{r.abnormal_flag === true ? <StatusBadge value="Abnormal" tone="danger" /> : r.abnormal_flag === false ? <StatusBadge value="Normal" tone="success" /> : "—"}</td>
                          <td>{r.notes || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="cell-sub">No analyte values available.</p>
              )}
            </div>
          ))}

          <div className="subcard no-print">
            <h3 className="section-title" style={{ marginBottom: 8 }}>Comments ({report.comments.length})</h3>
            {report.comments.length === 0 ? (
              <p className="cell-sub" style={{ marginBottom: 10 }}>No comments yet.</p>
            ) : (
              <div className="timeline" style={{ marginBottom: 12 }}>
                {report.comments.map((c) => (
                  <div key={c.id} className="timeline-item">
                    <div>
                      <strong>{c.author_role} #{c.author_user_id}</strong>
                      <p style={{ marginTop: 2 }}>{c.comment}</p>
                    </div>
                    <span className="cell-sub">{formatDateTime(c.created_at)}</span>
                  </div>
                ))}
              </div>
            )}
            <form onSubmit={submitComment} style={{ display: "flex", gap: 8 }}>
              <input
                className="input"
                placeholder="Add a clinical comment..."
                value={comment}
                onChange={(e) => setComment(e.target.value)}
              />
              <button type="submit" className="btn btn-light" disabled={commentBusy || !comment.trim()}>
                {commentBusy ? <Spinner small /> : "Add"}
              </button>
            </form>
          </div>

          {report.status === "Finalized" && !report.open_correction && (
            <form className="subcard no-print" onSubmit={submitCorrection}>
              <h3 className="section-title" style={{ marginBottom: 6 }}>Request Report Correction</h3>
              <p className="cell-sub" style={{ marginBottom: 8 }}>
                If a finalized analyte value requires review, send a correction request to the Pathologist.
              </p>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  className="input"
                  placeholder="Describe the discrepancy or correction needed..."
                  value={corrReason}
                  onChange={(e) => setCorrReason(e.target.value)}
                />
                <button type="submit" className="btn btn-danger btn-sm" disabled={corrBusy}>
                  {corrBusy && <Spinner small />} Request Correction
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </Modal>
  );
}

export default function ConsultationsPage() {
  const toast = useToast();

  const [mode, setMode] = useState("queue"); // "queue" | "history"
  const [queue, setQueue] = useState([]);
  const [historyVisits, setHistoryVisits] = useState([]);
  const [catalog, setCatalog] = useState([]);

  const [selectedVisit, setSelectedVisit] = useState(null);
  const [visitDetail, setVisitDetail] = useState(null);
  const [patientHistory, setPatientHistory] = useState([]);
  const [consultation, setConsultation] = useState(null);
  const [labOrders, setLabOrders] = useState([]);
  const [labReports, setLabReports] = useState([]);
  const [form, setForm] = useState(EMPTY_FORM);
  const [workspaceTab, setWorkspaceTab] = useState("clinical");

  const [loadingQueue, setLoadingQueue] = useState(true);
  const [loadingConsultation, setLoadingConsultation] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [consultationError, setConsultationError] = useState("");
  const [confirmComplete, setConfirmComplete] = useState(false);
  const [completeBusy, setCompleteBusy] = useState(false);
  const [completeError, setCompleteError] = useState("");

  const [stageModal, setStageModal] = useState(null);
  const [stageReason, setStageReason] = useState("");
  const [stageBusy, setStageBusy] = useState(false);
  const [stageError, setStageError] = useState("");

  const [labModal, setLabModal] = useState(null);
  const [cancelItem, setCancelItem] = useState(null);
  const [viewReportId, setViewReportId] = useState(null);

  const loadQueue = useCallback(async () => {
    setError("");
    try {
      const [queueData, allVisits, tests] = await Promise.all([
        api("/doctor-queue"),
        fetchAll("/visits"),
        api("/laboratory/tests").catch(() => []),
      ]);
      setQueue(Array.isArray(queueData) ? queueData : []);
      setHistoryVisits(Array.isArray(allVisits) ? allVisits.filter((v) => v.status !== "With Doctor") : []);
      setCatalog(Array.isArray(tests) ? tests : []);
    } catch (e) {
      if (!e.redirecting) setError(e.message || "Unable to load the Doctor queue.");
    } finally {
      setLoadingQueue(false);
    }
  }, []);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const loadLabForVisit = useCallback(async (visitId) => {
    const [orders, reports] = await Promise.all([
      api(`/laboratory/visits/${encodeURIComponent(visitId)}/orders`).catch(() => []),
      api(`/laboratory/visits/${encodeURIComponent(visitId)}/reports`).catch(() => []),
    ]);
    setLabOrders(Array.isArray(orders) ? orders : []);
    setLabReports(Array.isArray(reports) ? reports : []);
  }, []);

  const selectVisit = useCallback(async (visit, isHistory = false) => {
    setSelectedVisit(visit);
    setConsultation(null);
    setVisitDetail(null);
    setPatientHistory([]);
    setLabOrders([]);
    setLabReports([]);
    setForm(EMPTY_FORM);
    setConsultationError("");
    setWorkspaceTab("clinical");
    setLoadingConsultation(true);

    try {
      let consultData = null;
      try {
        consultData = await api(`/consultations/visits/${encodeURIComponent(visit.visit_id)}`);
      } catch (e) {
        if (e.status !== 404) throw e;
        if (!isHistory && visit.status === "With Doctor") {
          consultData = await api(`/consultations/visits/${encodeURIComponent(visit.visit_id)}`, {
            method: "POST",
            body: {},
          });
        }
      }

      const [vDetail, pVisits] = await Promise.all([
        api(`/visits/${encodeURIComponent(visit.visit_id)}`).catch(() => null),
        api(`/patients/${encodeURIComponent(visit.patient_business_id)}/visits?limit=10&offset=0`).catch(() => ({ items: [] })),
      ]);
      await loadLabForVisit(visit.visit_id);

      setVisitDetail(vDetail);
      setPatientHistory(pVisits?.items || []);
      setConsultation(consultData);
      if (consultData) {
        setForm({
          chief_complaint: consultData.chief_complaint || "",
          history_of_present_illness: consultData.history_of_present_illness || "",
          examination_notes: consultData.examination_notes || "",
          diagnosis: consultData.diagnosis || "",
          treatment_plan: consultData.treatment_plan || "",
          follow_up_notes: consultData.follow_up_notes || "",
        });
      }
    } catch (e) {
      if (!e.redirecting) {
        setConsultationError(e.message || "Unable to open this consultation.");
      }
    } finally {
      setLoadingConsultation(false);
    }
  }, [loadLabForVisit]);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function saveDraft(event) {
    event.preventDefault();
    if (!selectedVisit || !consultation) return;
    setSaving(true);
    setConsultationError("");
    try {
      const data = await api(`/consultations/visits/${encodeURIComponent(selectedVisit.visit_id)}`, {
        method: "PATCH",
        body: form,
      });
      setConsultation(data);
      toast.success("Consultation draft saved successfully.");
    } catch (e) {
      if (!e.redirecting) setConsultationError(e.message || "Unable to save the consultation.");
    } finally {
      setSaving(false);
    }
  }

  async function completeConsultation() {
    if (!selectedVisit || !consultation) return;
    setCompleteBusy(true);
    setCompleteError("");
    try {
      const updated = await api(`/consultations/visits/${encodeURIComponent(selectedVisit.visit_id)}`, {
        method: "PATCH",
        body: form,
      });
      setConsultation(updated);
      const completed = await api(`/consultations/visits/${encodeURIComponent(selectedVisit.visit_id)}/complete`, {
        method: "POST",
        body: {},
      });
      setConsultation(completed);
      setConfirmComplete(false);
      toast.success("Consultation completed. You can now issue a prescription on the Prescriptions page.");
      setSelectedVisit(null);
      setConsultation(null);
      setForm(EMPTY_FORM);
      await loadQueue();
    } catch (e) {
      if (!e.redirecting) setCompleteError(e.message || "Unable to complete the consultation.");
    } finally {
      setCompleteBusy(false);
    }
  }

  async function moveVisitStage(event) {
    event.preventDefault();
    if (!selectedVisit || !stageModal) return;
    setStageBusy(true);
    setStageError("");
    try {
      if (consultation?.status === "Draft") {
        await api(`/consultations/visits/${encodeURIComponent(selectedVisit.visit_id)}`, {
          method: "PATCH",
          body: form,
        });
      }
      await api(`/patients/visits/${encodeURIComponent(selectedVisit.visit_id)}/status`, {
        method: "PATCH",
        body: { status: stageModal, reason: stageReason.trim() || null },
      });
      toast.success(`Visit ${selectedVisit.visit_id} moved to ${stageModal}.`);
      setStageModal(null);
      setStageReason("");
      setSelectedVisit(null);
      setConsultation(null);
      await loadQueue();
    } catch (e) {
      if (!e.redirecting) setStageError(e.message);
    } finally {
      setStageBusy(false);
    }
  }

  const totalWaiting = queue.length;
  const emergencyWaiting = queue.filter((item) => item.priority === "Emergency").length;
  const normalWaiting = queue.filter((item) => item.priority === "Normal").length;
  const listToDisplay = mode === "queue" ? queue : historyVisits;

  return (
    <AppShell
      title="Doctor Consultations"
      subtitle="Consultation Queue (With Doctor) and clinical history"
      actions={
        <button
          type="button"
          className="btn btn-light"
          onClick={() => { setLoadingQueue(true); loadQueue(); }}
          disabled={loadingQueue}
        >
          <i className="bi bi-arrow-clockwise" /> Refresh queue
        </button>
      }
    >
      <Alert>{error}</Alert>

      <div className="grid grid-stats">
        <StatCard icon="bi-people" label="Consultation Queue (With Doctor)" value={totalWaiting} />
        <StatCard icon="bi-exclamation-triangle" label="Emergency Waiting" value={emergencyWaiting} tone={emergencyWaiting > 0 ? "danger" : undefined} />
        <StatCard icon="bi-person" label="Normal Priority" value={normalWaiting} />
        <StatCard icon="bi-clock-history" label="Other / Past Visits" value={historyVisits.length} />
      </div>

      <Tabs
        active={mode}
        onChange={(next) => { setMode(next); setSelectedVisit(null); setConsultation(null); }}
        tabs={[
          { key: "queue", label: "Consultation Queue (With Doctor)", icon: "bi-file-medical", badge: queue.length },
          { key: "history", label: "Consultation & Visit History", icon: "bi-clock-history", badge: historyVisits.length },
        ]}
      />

      <div className="split-grid">
        <section className="card">
          <div className="card-head">
            <div>
              <h2>{mode === "queue" ? "Consultation Queue" : "Past & Other Stage Visits"}</h2>
              <p>{mode === "queue" ? "Ordered Emergency-first, oldest waiting first." : "Visits in other stages or completed."}</p>
            </div>
            <span className="badge badge-info">{listToDisplay.length}</span>
          </div>

          {loadingQueue ? (
            <LoadingBlock text="Loading visits..." />
          ) : listToDisplay.length === 0 ? (
            <EmptyState icon="bi-person-check" title={mode === "queue" ? "No patients waiting" : "No visit history"}>
              {mode === "queue"
                ? "Patients assigned to you will appear here when they reach the With Doctor stage."
                : "Completed or referred visits will appear here."}
            </EmptyState>
          ) : (
            <div className="consultation-queue">
              {listToDisplay.map((visit) => {
                const active = selectedVisit?.visit_id === visit.visit_id;
                return (
                  <button
                    type="button"
                    key={visit.visit_id}
                    className={`consultation-queue-item${active ? " active" : ""}`}
                    onClick={() => selectVisit(visit, mode === "history")}
                  >
                    <div className="consultation-queue-heading">
                      <strong>{visit.patient_name}</strong>
                      <StatusBadge value={visit.priority} />
                    </div>
                    <span className="cell-sub">{visit.patient_business_id}</span>
                    <div className="consultation-queue-meta">
                      <span>{visit.visit_id}</span>
                      {mode === "queue" ? (
                        <span>{formatWaitingTime(visit.waiting_minutes)}</span>
                      ) : (
                        <StatusBadge value={visit.status} />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="card">
          {!selectedVisit ? (
            <EmptyState icon="bi-file-medical" title="Select a patient">
              Choose a patient from the list to view clinical details, lab orders, and consultation notes.
            </EmptyState>
          ) : loadingConsultation ? (
            <LoadingBlock text="Opening patient workspace..." />
          ) : consultationError ? (
            <Alert>{consultationError}</Alert>
          ) : (
            <>
              <div className="consultation-header">
                <div>
                  <h2>{selectedVisit.patient_name}</h2>
                  <p className="cell-sub">
                    Patient ID: {selectedVisit.patient_business_id} · Visit ID: {selectedVisit.visit_id}
                  </p>
                </div>
                <div className="row-actions">
                  <StatusBadge value={visitDetail?.status || selectedVisit.status} />
                  {consultation && <StatusBadge value={`Note: ${consultation.status}`} tone={consultation.status === "Completed" ? "success" : "info"} />}
                </div>
              </div>

              <div style={{ marginBottom: 16 }}>
                <Tabs
                  active={workspaceTab}
                  onChange={setWorkspaceTab}
                  tabs={[
                    { key: "clinical", label: "Clinical Notes", icon: "bi-journal-medical" },
                    { key: "lab", label: "Lab Orders & Reports", icon: "bi-eyedropper", badge: labOrders.length },
                    { key: "patient", label: "Patient & Visit History", icon: "bi-person-vcard", badge: patientHistory.length },
                  ]}
                />
              </div>

              {workspaceTab === "clinical" && (
                consultation ? (
                  <>
                    {consultation.status === "Completed" ? (
                      <Alert type="success">
                        This consultation is completed and read-only. Create or manage its prescription from the Prescriptions page.
                      </Alert>
                    ) : (
                      <Alert type="info">
                        Changes save as a draft. You can either send the patient to Lab Tests / Pharmacy / Printing, or Complete the consultation.
                      </Alert>
                    )}

                    <form onSubmit={saveDraft} style={{ marginTop: 14 }}>
                      <div className="consultation-fields">
                        {CLINICAL_FIELDS.map((field) => (
                          <div className={field.name === "chief_complaint" || field.name === "diagnosis" ? "full" : ""} key={field.name}>
                            <Field label={field.label} htmlFor={`consultation-${field.name}`}>
                              <textarea
                                id={`consultation-${field.name}`}
                                className="textarea"
                                rows={field.name === "chief_complaint" ? 2 : 3}
                                maxLength={10000}
                                placeholder={field.placeholder}
                                value={form[field.name]}
                                disabled={saving || consultation.status !== "Draft" || (visitDetail?.status || selectedVisit.status) !== "With Doctor"}
                                onChange={(event) => updateField(field.name, event.target.value)}
                              />
                            </Field>
                          </div>
                        ))}
                      </div>

                      {consultation.status === "Draft" && (visitDetail?.status || selectedVisit.status) === "With Doctor" && (
                        <div className="consultation-actions">
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginRight: "auto" }}>
                            {DOCTOR_STAGE_TARGETS.map((target) => (
                              <button
                                key={target}
                                type="button"
                                className="btn btn-light btn-sm"
                                disabled={saving || completeBusy}
                                onClick={() => { setStageReason(""); setStageError(""); setStageModal(target); }}
                              >
                                <i className="bi bi-arrow-right-circle" /> Send to {target}
                              </button>
                            ))}
                          </div>
                          <button type="submit" className="btn btn-light" disabled={saving || completeBusy}>
                            {saving ? <Spinner small /> : <i className="bi bi-save" />} Save draft
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={saving || completeBusy}
                            onClick={() => { setCompleteError(""); setConfirmComplete(true); }}
                          >
                            Complete consultation <i className="bi bi-check2-circle" />
                          </button>
                        </div>
                      )}
                    </form>
                  </>
                ) : (
                  <EmptyState icon="bi-journal-x" title="No consultation record">
                    No consultation draft has been started for this visit yet.
                  </EmptyState>
                )
              )}

              {workspaceTab === "lab" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                  <div className="card-head" style={{ marginBottom: 0 }}>
                    <div>
                      <h2>Laboratory Orders</h2>
                      <p>Order tests while the visit is With Doctor, track progress, and review finalized reports.</p>
                    </div>
                    {(visitDetail?.status || selectedVisit.status) === "With Doctor" && (
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => setLabModal({ mode: "create" })}
                      >
                        <i className="bi bi-plus-lg" /> New Lab Order
                      </button>
                    )}
                  </div>

                  {labReports.length > 0 && (
                    <div className="subcard">
                      <h3 className="section-title" style={{ marginBottom: 8 }}>Finalized Reports</h3>
                      <div className="table-wrap">
                        <table className="table-compact">
                          <thead>
                            <tr><th>Report #</th><th>Order #</th><th>Tests</th><th>Status</th><th>Finalized</th><th>Action</th></tr>
                          </thead>
                          <tbody>
                            {labReports.map((r) => (
                              <tr key={r.report_id}>
                                <td className="cell-strong">{r.report_code}</td>
                                <td>{r.order_code}</td>
                                <td>{r.test_count}</td>
                                <td><StatusBadge value={r.status} /></td>
                                <td>{formatDateTime(r.finalized_at)}</td>
                                <td>
                                  <button type="button" className="btn btn-light btn-sm" onClick={() => setViewReportId(r.report_id)}>
                                    View Report
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  {labOrders.length === 0 ? (
                    <EmptyState icon="bi-eyedropper" title="No laboratory orders">
                      No lab tests have been ordered for this visit.
                    </EmptyState>
                  ) : (
                    labOrders.map((order) => (
                      <div key={order.order_id} className="subcard">
                        <div className="card-head" style={{ marginBottom: 8 }}>
                          <div>
                            <strong>{order.order_code}</strong>
                            <span className="cell-sub">Ordered {formatDateTime(order.created_at)}{order.clinical_notes ? ` · ${order.clinical_notes}` : ""}</span>
                          </div>
                          <div className="row-actions">
                            {order.report_id && (
                              <button type="button" className="btn btn-light btn-sm" onClick={() => setViewReportId(order.report_id)}>
                                Open Report ({order.report_code})
                              </button>
                            )}
                            {!order.report_id && (visitDetail?.status || selectedVisit.status) === "With Doctor" && (
                              <button type="button" className="btn btn-light btn-sm" onClick={() => setLabModal({ mode: "add", order })}>
                                <i className="bi bi-plus-lg" /> Add Tests
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="table-wrap">
                          <table className="table-compact">
                            <thead>
                              <tr><th>Code</th><th>Test</th><th>Specimen</th><th>Status</th><th>Sample</th><th>Action</th></tr>
                            </thead>
                            <tbody>
                              {order.items.map((item) => (
                                <tr key={item.item_id}>
                                  <td className="cell-strong">{item.test_code}</td>
                                  <td>{item.test_name}</td>
                                  <td>{item.specimen_type}</td>
                                  <td><StatusBadge value={item.status} /></td>
                                  <td>{item.sample_code || "—"}</td>
                                  <td>
                                    {item.status === "Ordered" ? (
                                      <IconButton icon="bi-x-circle" tone="danger" title="Cancel test" onClick={() => setCancelItem(item)} />
                                    ) : "—"}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {workspaceTab === "patient" && (
                <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                  <dl className="detail-list">
                    <div><dt>Patient Name</dt><dd>{selectedVisit.patient_name}</dd></div>
                    <div><dt>Patient ID</dt><dd>{selectedVisit.patient_business_id}</dd></div>
                    <div><dt>Visit ID</dt><dd>{selectedVisit.visit_id}</dd></div>
                    <div><dt>Priority</dt><dd><StatusBadge value={selectedVisit.priority} /></dd></div>
                    <div><dt>Visit Created</dt><dd>{formatDateTime(selectedVisit.created_at)}</dd></div>
                    <div><dt>Current Stage</dt><dd><StatusBadge value={visitDetail?.status || selectedVisit.status} /></dd></div>
                  </dl>

                  <div>
                    <h3 className="section-title" style={{ marginBottom: 8 }}>Patient&apos;s Visits With You</h3>
                    {patientHistory.length === 0 ? (
                      <p className="cell-sub">No prior visits recorded with you.</p>
                    ) : (
                      <div className="table-wrap">
                        <table className="table-compact">
                          <thead><tr><th>Visit ID</th><th>Priority</th><th>Status</th><th>Created</th><th>Closed</th></tr></thead>
                          <tbody>
                            {patientHistory.map((h) => (
                              <tr key={h.visit_id}>
                                <td className="cell-strong">{h.visit_id}</td>
                                <td><StatusBadge value={h.priority} /></td>
                                <td><StatusBadge value={h.status} /></td>
                                <td>{formatDateTime(h.created_at)}</td>
                                <td>{formatDateTime(h.closed_at)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {confirmComplete && (
        <ConfirmDialog
          title="Complete consultation?"
          message="This will permanently complete the consultation and mark the visit as Completed. Clinical notes will become read-only and you can then issue a prescription."
          confirmLabel="Complete consultation"
          danger
          busy={completeBusy}
          error={completeError}
          onConfirm={completeConsultation}
          onCancel={() => { if (!completeBusy) { setConfirmComplete(false); setCompleteError(""); } }}
        />
      )}

      {stageModal && (
        <Modal
          title={`Send Visit to ${stageModal}`}
          subtitle={`Visit ${selectedVisit?.visit_id} · Saves current draft and moves visit stage.`}
          size="sm"
          onClose={() => setStageModal(null)}
          busy={stageBusy}
          footer={
            <>
              <button type="button" className="btn btn-light" onClick={() => setStageModal(null)} disabled={stageBusy}>Cancel</button>
              <button type="submit" form="doc-stage-form" className="btn btn-primary" disabled={stageBusy}>
                {stageBusy && <Spinner small />} Send to {stageModal}
              </button>
            </>
          }
        >
          <Alert>{stageError}</Alert>
          <form id="doc-stage-form" onSubmit={moveVisitStage}>
            <Field label="Handoff note (optional)" htmlFor="doc-stage-reason">
              <textarea
                id="doc-stage-reason"
                className="textarea"
                rows={3}
                placeholder={`Optional instructions for ${stageModal}...`}
                value={stageReason}
                onChange={(e) => setStageReason(e.target.value)}
              />
            </Field>
          </form>
        </Modal>
      )}

      {labModal && selectedVisit && (
        <LabOrderModal
          visitId={selectedVisit.visit_id}
          catalog={catalog}
          existingOrder={labModal.mode === "add" ? labModal.order : null}
          onClose={() => setLabModal(null)}
          onSaved={async (msg) => {
            setLabModal(null);
            toast.success(msg);
            await loadLabForVisit(selectedVisit.visit_id);
          }}
        />
      )}

      {cancelItem && selectedVisit && (
        <CancelLabItemModal
          item={cancelItem}
          onClose={() => setCancelItem(null)}
          onSaved={async (msg) => {
            setCancelItem(null);
            toast.success(msg);
            await loadLabForVisit(selectedVisit.visit_id);
          }}
        />
      )}

      {viewReportId && (
        <LabReportModal
          reportId={viewReportId}
          onClose={() => setViewReportId(null)}
          onUpdated={() => selectedVisit && loadLabForVisit(selectedVisit.visit_id)}
        />
      )}
    </AppShell>
  );
}
