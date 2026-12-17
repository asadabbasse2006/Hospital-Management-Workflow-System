import { useCallback, useEffect, useMemo, useState } from "react";
import { api, fetchAll } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import AppShell from "../components/AppShell";
import LabReportViewer from "../components/LabReportViewer";
import { useToast } from "../components/Toast";
import TransitionVisitModal from "../components/TransitionVisitModal";
import {
  Alert,
  EmptyState,
  Field,
  IconButton,
  LoadingBlock,
  Modal,
  Spinner,
  StatCard,
  StatusBadge,
  TabPanel,
  Tabs,
} from "../components/ui";
import {
  formatCurrency,
  formatDateTime,
  formatDecimal,
  formatWaitingTime,
} from "../lib/format";

const CLINICAL_FIELDS = [
  { name: "chief_complaint", label: "Chief complaint", placeholder: "What is the patient's main concern?" },
  { name: "history_of_present_illness", label: "Medical history / present illness", placeholder: "Document relevant medical history and current illness..." },
  { name: "examination_notes", label: "Examination findings", placeholder: "Record physical examination findings and vital signs..." },
  { name: "diagnosis", label: "Diagnosis", placeholder: "Enter the clinical diagnosis..." },
  { name: "treatment_plan", label: "Treatment plan", placeholder: "Document clinical management and care plan..." },
  { name: "follow_up_notes", label: "Clinical & follow-up notes", placeholder: "Document patient instructions and follow-up schedule..." },
];

const EMPTY_FORM = {
  chief_complaint: "",
  history_of_present_illness: "",
  examination_notes: "",
  diagnosis: "",
  treatment_plan: "",
  follow_up_notes: "",
};

const DOSAGE_UNITS = [
  "tablet",
  "capsule",
  "ml",
  "mg",
  "drop",
  "puff",
  "sachet",
  "application",
  "vial",
  "unit",
];

const ROUTES = [
  "Oral",
  "Topical",
  "Intravenous (IV)",
  "Intramuscular (IM)",
  "Subcutaneous (SC)",
  "Inhalation",
  "Sublingual",
  "Ophthalmic",
  "Otic",
  "Nasal",
];

const FREQUENCY_OPTIONS = [
  "Once daily",
  "Twice daily",
  "Three times daily",
  "Every 6 hours",
  "Every 8 hours",
  "Every 12 hours",
  "At bedtime",
  "As needed",
];

const LAB_PRIORITIES = ["Routine", "Urgent", "STAT"];
const DOCTOR_STAGE_TARGETS = ["Lab Tests", "Pharmacy", "Printing"];

const EMPTY_MED_BUILDER = {
  medicine_id: "",
  dosage_amount: "",
  dosage_unit: "",
  route: "",
  frequency: "",
  custom_frequency: "",
  duration_days: "",
  quantity: "",
  instructions: "",
};

function splitDosageDisplay(dosageText, fallbackUnit = "") {
  const cleaned = (dosageText || "").trim();
  if (!cleaned) return { amount: "", unit: fallbackUnit };
  const parts = cleaned.split(/\s+/);
  if (parts.length >= 2) {
    const candidateUnit = parts.slice(1).join(" ");
    return { amount: parts[0], unit: candidateUnit };
  }
  return { amount: cleaned, unit: fallbackUnit };
}

function LabOrderModal({ visitId, catalog, existingOrder, onClose, onSaved }) {
  const [selectedMap, setSelectedMap] = useState({});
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

  const selectedEntries = Object.values(selectedMap);

  function toggleTest(test) {
    setSelectedMap((prev) => {
      const next = { ...prev };
      if (next[test.id]) {
        delete next[test.id];
      } else {
        next[test.id] = {
          test_id: test.id,
          code: test.code,
          name: test.name,
          priority: "Routine",
          instructions: "",
        };
      }
      return next;
    });
  }

  function updateTestMeta(testId, key, val) {
    setSelectedMap((prev) => ({
      ...prev,
      [testId]: { ...prev[testId], [key]: val },
    }));
  }

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (selectedEntries.length === 0) {
      return setError("Select at least one laboratory test.");
    }
    const itemsPayload = selectedEntries.map((entry) => ({
      test_id: entry.test_id,
      priority: entry.priority,
      instructions: entry.instructions.trim() || null,
    }));

    setBusy(true);
    try {
      if (existingOrder) {
        await api(`/laboratory/orders/${existingOrder.order_id}/items`, {
          method: "POST",
          body: { items: itemsPayload },
        });
        await onSaved("Tests added to laboratory order.");
      } else {
        await api("/laboratory/orders", {
          method: "POST",
          body: {
            visit_id: visitId,
            items: itemsPayload,
            clinical_notes: clinicalNotes.trim() || null,
          },
        });
        await onSaved("Laboratory order submitted.");
      }
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={existingOrder ? `Add Tests to ${existingOrder.order_code}` : "Submit Immediate Laboratory Order"}
      subtitle={`Visit ${visitId} · Useful when sending patient to Lab Tests before completing diagnosis`}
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
            <i className="bi bi-search" aria-hidden="true" />
            <input
              className="input"
              placeholder="Search tests by code, name, category, or specimen"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <span className="badge badge-info">{selectedEntries.length} selected</span>
        </div>

        <div className="picker" style={{ maxHeight: 220, marginBottom: 14 }}>
          {filteredTests.length === 0 ? (
            <div style={{ padding: 14 }} className="cell-sub">No matching tests available.</div>
          ) : (
            filteredTests.map((t) => {
              const checked = Boolean(selectedMap[t.id]);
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
                    <input type="checkbox" checked={checked} onChange={() => toggleTest(t)} />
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

        {selectedEntries.length > 0 && (
          <div className="subcard" style={{ marginBottom: 14 }}>
            <strong style={{ display: "block", marginBottom: 8 }}>Priority &amp; Preparation Instructions</strong>
            {selectedEntries.map((entry) => (
              <div
                key={entry.test_id}
                style={{
                  display: "grid",
                  gridTemplateColumns: "minmax(150px, 1.1fr) 130px minmax(180px, 1.4fr)",
                  gap: 8,
                  alignItems: "center",
                  marginBottom: 8,
                }}
              >
                <span className="cell-strong">{entry.code} — {entry.name}</span>
                <select
                  className="select"
                  aria-label={`Priority for ${entry.name}`}
                  value={entry.priority}
                  onChange={(e) => updateTestMeta(entry.test_id, "priority", e.target.value)}
                >
                  {LAB_PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
                <input
                  className="input"
                  aria-label={`Instructions for ${entry.name}`}
                  placeholder="Preparation / test notes (optional)"
                  value={entry.instructions}
                  onChange={(e) => updateTestMeta(entry.test_id, "instructions", e.target.value)}
                />
              </div>
            ))}
          </div>
        )}

        {!existingOrder && (
          <Field label="General clinical notes for lab (optional)" htmlFor="lab-clinical-notes">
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
          <LabReportViewer
            report={report}
            showOrderCode
            showNotes
            resultHeader="Value"
            specimenInfo
            emptyResultsMessage="No analyte values available."
            banner={
              report.open_correction && (
                <Alert type="warning">
                  Open correction request: &ldquo;{report.open_correction.reason}&rdquo; ({report.open_correction.status})
                </Alert>
              )
            }
          />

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
  const { user } = useAuth();
  const toast = useToast();

  const [mode, setMode] = useState("queue"); // "queue" | "history"
  const [queue, setQueue] = useState([]);
  const [historyVisits, setHistoryVisits] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [formulary, setFormulary] = useState([]);

  const [selectedVisit, setSelectedVisit] = useState(null);
  const [visitDetail, setVisitDetail] = useState(null);
  const [patientHistory, setPatientHistory] = useState([]);
  const [consultation, setConsultation] = useState(null);
  const [existingRx, setExistingRx] = useState(null);
  const [labOrders, setLabOrders] = useState([]);
  const [labReports, setLabReports] = useState([]);

  const [form, setForm] = useState(EMPTY_FORM);
  const [prescriptionNotes, setPrescriptionNotes] = useState("");
  const [medDraftItems, setMedDraftItems] = useState([]);
  const [medBuilder, setMedBuilder] = useState(EMPTY_MED_BUILDER);
  const [editingMedIndex, setEditingMedIndex] = useState(null);
  const [medSearch, setMedSearch] = useState("");
  const [medFormError, setMedFormError] = useState("");

  const [stagedLabs, setStagedLabs] = useState([]);
  const [labSearch, setLabSearch] = useState("");
  const [labPickId, setLabPickId] = useState("");
  const [labPickPriority, setLabPickPriority] = useState("Routine");
  const [labPickInstructions, setLabPickInstructions] = useState("");
  const [labClinicalNotes, setLabClinicalNotes] = useState("");
  const [labStageError, setLabStageError] = useState("");

  const [noOrderStage, setNoOrderStage] = useState("Printing");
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
  const [labModal, setLabModal] = useState(null);
  const [cancelItem, setCancelItem] = useState(null);
  const [viewReportId, setViewReportId] = useState(null);

  const medById = useMemo(
    () => new Map(formulary.map((m) => [m.id, m])),
    [formulary],
  );
  const testById = useMemo(
    () => new Map(catalog.map((t) => [t.id, t])),
    [catalog],
  );

  const loadQueue = useCallback(async () => {
    setError("");
    try {
      const [queueData, allVisits, tests, meds] = await Promise.all([
        api("/doctor-queue"),
        fetchAll("/visits"),
        api("/laboratory/tests").catch(() => []),
        api("/pharmacy/prescriptions/formulary?limit=200").catch(() => []),
      ]);
      setQueue(Array.isArray(queueData) ? queueData : []);
      setHistoryVisits(Array.isArray(allVisits) ? allVisits.filter((v) => v.status !== "With Doctor") : []);
      setCatalog(Array.isArray(tests) ? tests : []);
      setFormulary(Array.isArray(meds) ? meds : []);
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

  const loadRxForVisit = useCallback(async (visitId) => {
    try {
      const rx = await api(`/pharmacy/prescriptions/visits/${encodeURIComponent(visitId)}`);
      setExistingRx(rx);
      setPrescriptionNotes(rx.notes || "");
      if (rx.status === "Draft") {
        setMedDraftItems(
          (rx.items || []).map((item) => {
            const parsed = splitDosageDisplay(item.dosage, item.unit_of_measure);
            return {
              local_id: `saved-${item.id}`,
              saved_status: "Draft",
              medicine_id: item.medicine_id,
              medicine_name: item.medicine_name || `Medicine #${item.medicine_id}`,
              strength: item.strength || "",
              dosage: item.dosage,
              dosage_amount: parsed.amount,
              dosage_unit: item.unit_of_measure || parsed.unit || "tablet",
              route: item.route || "",
              frequency: item.frequency,
              duration_days: item.duration_days ? String(item.duration_days) : "",
              quantity: String(Number(item.quantity)),
              instructions: item.instructions || "",
            };
          }),
        );
      } else {
        setMedDraftItems([]);
      }
    } catch {
      setExistingRx(null);
      setPrescriptionNotes("");
      setMedDraftItems([]);
    }
  }, []);

  const selectVisit = useCallback(async (visit, isHistory = false) => {
    setSelectedVisit(visit);
    setConsultation(null);
    setExistingRx(null);
    setVisitDetail(null);
    setPatientHistory([]);
    setLabOrders([]);
    setLabReports([]);
    setForm(EMPTY_FORM);
    setPrescriptionNotes("");
    setMedDraftItems([]);
    setMedBuilder(EMPTY_MED_BUILDER);
    setEditingMedIndex(null);
    setMedFormError("");
    setStagedLabs([]);
    setLabPickId("");
    setLabPickPriority("Routine");
    setLabPickInstructions("");
    setLabClinicalNotes("");
    setLabStageError("");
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
      await Promise.all([
        loadLabForVisit(visit.visit_id),
        loadRxForVisit(visit.visit_id),
      ]);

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
  }, [loadLabForVisit, loadRxForVisit]);

  function updateField(name, value) {
    setForm((current) => ({ ...current, [name]: value }));
  }

  const filteredFormulary = useMemo(() => {
    const q = medSearch.trim().toLowerCase();
    if (!q) return formulary;
    return formulary.filter((m) =>
      `${m.medicine_code} ${m.generic_name} ${m.brand_name || ""} ${m.strength || ""} ${m.dosage_form}`
        .toLowerCase()
        .includes(q),
    );
  }, [formulary, medSearch]);

  function handleSelectMedicine(medIdValue) {
    const med = medById.get(Number(medIdValue));
    setMedBuilder((prev) => ({
      ...prev,
      medicine_id: medIdValue,
      dosage_unit: med ? (med.unit_of_measure || prev.dosage_unit || "tablet") : prev.dosage_unit,
    }));
  }

  function handleAddOrUpdateMedication() {
    setMedFormError("");
    const medId = Number(medBuilder.medicine_id);
    const med = medById.get(medId);
    if (!medId || !med) {
      return setMedFormError("Select a medication from the catalog.");
    }
    const dosageAmt = medBuilder.dosage_amount.trim();
    const dosageUnit = medBuilder.dosage_unit.trim() || med.unit_of_measure || "unit";
    if (!dosageAmt) {
      return setMedFormError("Enter the dosage per administration (for example, 1 or 5).");
    }
    const resolvedFreq =
      medBuilder.frequency === "__custom__"
        ? medBuilder.custom_frequency.trim()
        : medBuilder.frequency.trim();
    if (!resolvedFreq) {
      return setMedFormError("Select or enter a medication frequency.");
    }
    const qty = Number(medBuilder.quantity);
    if (!medBuilder.quantity.toString().trim() || Number.isNaN(qty) || qty <= 0) {
      return setMedFormError("Enter a valid quantity greater than 0.");
    }
    const durRaw = medBuilder.duration_days.toString().trim();
    let durVal = null;
    if (durRaw) {
      durVal = Number(durRaw);
      if (Number.isNaN(durVal) || durVal <= 0 || !Number.isInteger(durVal)) {
        return setMedFormError("Duration must be a positive whole number of days.");
      }
    }

    const dosageCombined = dosageAmt.toLowerCase().includes(dosageUnit.toLowerCase())
      ? dosageAmt
      : `${dosageAmt} ${dosageUnit}`;

    const entry = {
      local_id: editingMedIndex !== null ? medDraftItems[editingMedIndex].local_id : `local-${Date.now()}-${Math.random()}`,
      saved_status: "Unsaved",
      medicine_id: med.id,
      medicine_name: med.brand_name ? `${med.generic_name} (${med.brand_name})` : med.generic_name,
      strength: med.strength || "",
      dosage: dosageCombined,
      dosage_amount: dosageAmt,
      dosage_unit: dosageUnit,
      route: medBuilder.route.trim(),
      frequency: resolvedFreq,
      duration_days: durVal ? String(durVal) : "",
      quantity: String(qty),
      instructions: medBuilder.instructions.trim(),
    };

    setMedDraftItems((prev) =>
      editingMedIndex !== null
        ? prev.map((item, idx) => (idx === editingMedIndex ? entry : item))
        : [...prev, entry],
    );
    setEditingMedIndex(null);
    setMedBuilder(EMPTY_MED_BUILDER);
  }

  function editMedicationRow(index) {
    const row = medDraftItems[index];
    const isPreset = FREQUENCY_OPTIONS.includes(row.frequency);
    setEditingMedIndex(index);
    setMedBuilder({
      medicine_id: String(row.medicine_id),
      dosage_amount: row.dosage_amount || row.dosage,
      dosage_unit: row.dosage_unit || "tablet",
      route: row.route || "",
      frequency: isPreset ? row.frequency : "__custom__",
      custom_frequency: isPreset ? "" : row.frequency,
      duration_days: row.duration_days || "",
      quantity: row.quantity || "",
      instructions: row.instructions || "",
    });
    setMedFormError("");
  }

  function removeMedicationRow(index) {
    setMedDraftItems((prev) => prev.filter((_, idx) => idx !== index));
    if (editingMedIndex === index) {
      setEditingMedIndex(null);
      setMedBuilder(EMPTY_MED_BUILDER);
    }
  }

  const alreadyActiveLabTestIds = useMemo(() => {
    const ids = new Set();
    for (const order of labOrders) {
      for (const item of order.items || []) {
        if (item.status !== "Cancelled") ids.add(item.test_id);
      }
    }
    for (const st of stagedLabs) {
      ids.add(st.test_id);
    }
    return ids;
  }, [labOrders, stagedLabs]);

  const availableLabTests = useMemo(() => {
    const q = labSearch.trim().toLowerCase();
    return catalog.filter((t) => {
      if (!t.is_active) return false;
      if (alreadyActiveLabTestIds.has(t.id)) return false;
      if (!q) return true;
      return `${t.code} ${t.name} ${t.category || ""} ${t.specimen_type}`.toLowerCase().includes(q);
    });
  }, [catalog, alreadyActiveLabTestIds, labSearch]);

  function handleStageLabTest() {
    setLabStageError("");
    const tid = Number(labPickId);
    const test = testById.get(tid);
    if (!tid || !test) {
      return setLabStageError("Select a laboratory test from the catalog.");
    }
    if (alreadyActiveLabTestIds.has(tid)) {
      return setLabStageError("This test is already selected or ordered for this visit.");
    }
    setStagedLabs((prev) => [
      ...prev,
      {
        test_id: test.id,
        test_code: test.code,
        test_name: test.name,
        specimen_type: test.specimen_type,
        fee: test.fee,
        priority: labPickPriority,
        instructions: labPickInstructions.trim(),
      },
    ]);
    setLabPickId("");
    setLabPickPriority("Routine");
    setLabPickInstructions("");
  }

  function updateStagedLab(testId, key, val) {
    setStagedLabs((prev) =>
      prev.map((item) => (item.test_id === testId ? { ...item, [key]: val } : item)),
    );
  }

  function removeStagedLab(testId) {
    setStagedLabs((prev) => prev.filter((item) => item.test_id !== testId));
  }

  function buildMedicationsPayload() {
    return medDraftItems.map((m) => ({
      medicine_id: Number(m.medicine_id),
      dosage: m.dosage,
      dosage_unit: m.dosage_unit || null,
      route: m.route || null,
      frequency: m.frequency,
      duration_days: m.duration_days ? Number(m.duration_days) : null,
      quantity: Number(m.quantity).toFixed(3),
      instructions: m.instructions || null,
    }));
  }

  function buildStagedLabsPayload() {
    return stagedLabs.map((t) => ({
      test_id: t.test_id,
      priority: t.priority,
      instructions: t.instructions.trim() || null,
    }));
  }

  async function saveDraft(event) {
    event?.preventDefault();
    if (!selectedVisit || !consultation) return;
    setSaving(true);
    setConsultationError("");
    try {
      const saved = await api(
        `/consultations/visits/${encodeURIComponent(selectedVisit.visit_id)}/orders-draft`,
        {
          method: "PUT",
          body: {
            ...form,
            prescription_notes: prescriptionNotes.trim() || null,
            medications: buildMedicationsPayload(),
          },
        },
      );
      setConsultation(saved.consultation);
      setExistingRx(saved.prescription || null);
      setMedDraftItems((prev) =>
        prev.map((item) => ({ ...item, saved_status: "Draft" })),
      );
      toast.success("Consultation assessment and draft medications saved.");
    } catch (e) {
      if (!e.redirecting) setConsultationError(e.message || "Unable to save the consultation.");
    } finally {
      setSaving(false);
    }
  }

  async function finalizeConsultation() {
    if (!selectedVisit || !consultation) return;
    setCompleteBusy(true);
    setCompleteError("");
    try {
      const result = await api(
        `/consultations/visits/${encodeURIComponent(selectedVisit.visit_id)}/finalize`,
        {
          method: "POST",
          body: {
            ...form,
            prescription_notes: prescriptionNotes.trim() || null,
            medications: buildMedicationsPayload(),
            lab_clinical_notes: labClinicalNotes.trim() || null,
            lab_tests: buildStagedLabsPayload(),
            next_stage_when_no_orders: noOrderStage,
          },
        },
      );
      setConfirmComplete(false);
      toast.success(
        `Consultation finalized. Visit routed to ${result.visit_status}.`,
      );
      setSelectedVisit(null);
      setConsultation(null);
      setForm(EMPTY_FORM);
      setMedDraftItems([]);
      setStagedLabs([]);
      await loadQueue();
    } catch (e) {
      if (!e.redirecting) setCompleteError(e.message || "Unable to finalize the consultation.");
    } finally {
      setCompleteBusy(false);
    }
  }

  const currentVisitStatus = visitDetail?.status || selectedVisit?.status;
  const isWithDoctor = currentVisitStatus === "With Doctor";
  const isDraftConsult = consultation?.status === "Draft" && isWithDoctor;
  const hasSubmittedRx = existingRx && existingRx.status !== "Draft";
  const pendingExistingLabCount = useMemo(
    () =>
      labOrders.reduce(
        (acc, o) =>
          acc +
          (o.items || []).filter(
            (i) => !["Finalized", "Cancelled"].includes(i.status),
          ).length,
        0,
      ),
    [labOrders],
  );

  const predictedNextStage = useMemo(() => {
    if (stagedLabs.length > 0 || pendingExistingLabCount > 0) return "Lab Tests";
    if (medDraftItems.length > 0 || (existingRx && ["Issued", "Partially Dispensed"].includes(existingRx.status))) {
      return "Pharmacy";
    }
    return noOrderStage;
  }, [stagedLabs.length, pendingExistingLabCount, medDraftItems.length, existingRx, noOrderStage]);

  const totalWaiting = queue.length;
  const emergencyWaiting = queue.filter((item) => item.priority === "Emergency").length;
  const normalWaiting = queue.filter((item) => item.priority === "Normal").length;
  const listToDisplay = mode === "queue" ? queue : historyVisits;

  return (
    <AppShell
      title="Doctor Consultations"
      subtitle="Clinical examination, structured medication prescriptions, and laboratory orders"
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
              Choose a patient from the queue to record clinical findings, prescribe medications, and order laboratory investigations.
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
                    Patient ID: {selectedVisit.patient_business_id} · Visit ID: {selectedVisit.visit_id} · Ordering Doctor: {user?.full_name || user?.username}
                  </p>
                </div>
                <div className="row-actions">
                  <StatusBadge value={currentVisitStatus} />
                  {consultation && (
                    <StatusBadge
                      value={`Consultation: ${consultation.status}`}
                      tone={consultation.status === "Completed" ? "success" : "info"}
                    />
                  )}
                </div>
              </div>

              <div style={{ marginBottom: 16 }}>
                <Tabs
                  active={workspaceTab}
                  onChange={setWorkspaceTab}
                  idPrefix="consult-ws"
                  tabs={[
                    {
                      key: "clinical",
                      label: "Examination & Orders",
                      icon: "bi-journal-medical",
                      badge: medDraftItems.length + stagedLabs.length || undefined,
                    },
                    {
                      key: "lab",
                      label: "Lab Orders & Reports",
                      icon: "bi-eyedropper",
                      badge: labOrders.length,
                    },
                    {
                      key: "patient",
                      label: "Patient & Visit History",
                      icon: "bi-person-vcard",
                      badge: patientHistory.length,
                    },
                  ]}
                />
              </div>

              {workspaceTab === "clinical" && (
                <TabPanel prefix="consult-ws" tabKey="clinical">
                  {consultation ? (
                    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
                      {consultation.status === "Completed" ? (
                        <Alert type="success">
                          This consultation is finalized and read-only.
                          {isWithDoctor && " You can still review finalized lab reports and route this visit to Pharmacy or Printing below."}
                        </Alert>
                      ) : (
                        <Alert type="info">
                          Complete the clinical assessment below. Medication prescriptions and laboratory investigations are independent and optional — only items you explicitly add will be submitted.
                        </Alert>
                      )}

                      {/* SECTION A: Clinical Assessment */}
                      <section className="subcard" aria-labelledby="sec-clinical-heading">
                        <div className="card-head" style={{ marginBottom: 10 }}>
                          <div>
                            <h3 id="sec-clinical-heading" className="section-title">A. Clinical Assessment</h3>
                            <p className="cell-sub">Chief complaint, medical history, examination findings, diagnosis, and clinical notes.</p>
                          </div>
                        </div>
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
                                  disabled={saving || !isDraftConsult}
                                  onChange={(event) => updateField(field.name, event.target.value)}
                                />
                              </Field>
                            </div>
                          ))}
                        </div>
                      </section>

                      {/* SECTION B: Medication Prescriptions */}
                      <section className="subcard" aria-labelledby="sec-meds-heading">
                        <div className="card-head" style={{ marginBottom: 10 }}>
                          <div>
                            <h3 id="sec-meds-heading" className="section-title">B. Medication Prescriptions (Optional)</h3>
                            <p className="cell-sub">Select medications from the hospital formulary and specify dosage, route, frequency, duration, and quantity.</p>
                          </div>
                          {hasSubmittedRx ? (
                            <StatusBadge value={existingRx.fulfillment_status || existingRx.status} />
                          ) : (
                            <span className="badge badge-neutral">
                              {medDraftItems.length} medication{medDraftItems.length === 1 ? "" : "s"}
                            </span>
                          )}
                        </div>

                        {hasSubmittedRx ? (
                          <>
                            <p className="cell-sub" style={{ marginBottom: 8 }}>
                              Prescription <strong>{existingRx.prescription_number}</strong> · Issued {formatDateTime(existingRx.issued_at)}
                            </p>
                            <div className="table-wrap" role="region" aria-label="Submitted prescription items" tabIndex={0}>
                              <table className="table-compact" aria-label="Submitted prescription items">
                                <thead>
                                  <tr>
                                    <th scope="col">Medication</th>
                                    <th scope="col">Strength</th>
                                    <th scope="col">Dosage</th>
                                    <th scope="col">Route</th>
                                    <th scope="col">Frequency</th>
                                    <th scope="col">Duration</th>
                                    <th scope="col">Qty</th>
                                    <th scope="col">Instructions</th>
                                    <th scope="col">Status</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {(existingRx.items || []).map((item) => (
                                    <tr key={item.id}>
                                      <th scope="row" className="cell-strong">{item.medicine_name || `#${item.medicine_id}`}</th>
                                      <td>{item.strength || "—"}</td>
                                      <td>{item.dosage}</td>
                                      <td>{item.route || "—"}</td>
                                      <td>{item.frequency}</td>
                                      <td>{item.duration_days ? `${item.duration_days} days` : "—"}</td>
                                      <td className="cell-strong">{formatDecimal(item.quantity)} {item.unit_of_measure}</td>
                                      <td>{item.instructions || "—"}</td>
                                      <td><StatusBadge value={existingRx.fulfillment_status || existingRx.status} /></td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </>
                        ) : (
                          <>
                            {medDraftItems.length === 0 ? (
                              <p className="cell-sub" style={{ marginBottom: isDraftConsult ? 12 : 0 }}>
                                No medications added for this consultation.
                              </p>
                            ) : (
                              <div className="table-wrap" role="region" aria-label="Prescribed medications review" tabIndex={0} style={{ marginBottom: 14 }}>
                                <table className="table-compact" aria-label="Prescribed medications review">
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
                                      <th scope="col">Status</th>
                                      {isDraftConsult && <th scope="col">Actions</th>}
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {medDraftItems.map((item, idx) => (
                                      <tr key={item.local_id}>
                                        <th scope="row" className="cell-strong">{item.medicine_name}</th>
                                        <td>{item.strength || "—"}</td>
                                        <td>{item.dosage}</td>
                                        <td>{item.route || "—"}</td>
                                        <td>{item.frequency}</td>
                                        <td>{item.duration_days ? `${item.duration_days} days` : "—"}</td>
                                        <td className="cell-strong">{item.quantity} {item.dosage_unit}</td>
                                        <td>{item.instructions || "—"}</td>
                                        <td><StatusBadge value={item.saved_status || "Draft"} /></td>
                                        {isDraftConsult && (
                                          <td>
                                            <div className="row-actions">
                                              <IconButton icon="bi-pencil" title="Edit medication" onClick={() => editMedicationRow(idx)} />
                                              <IconButton icon="bi-trash" tone="danger" title="Remove medication" onClick={() => removeMedicationRow(idx)} />
                                            </div>
                                          </td>
                                        )}
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}

                            {isDraftConsult && (
                              <div className="card" style={{ padding: 16 }}>
                                <Alert>{medFormError}</Alert>
                                {formulary.length === 0 ? (
                                  <Alert type="warning">
                                    No active medicines exist in the pharmacy catalog yet. Ask an Administrator or Pharmacy Assistant to add medicines in the Pharmacy workspace.
                                  </Alert>
                                ) : (
                                  <>
                                    <div className="form-grid">
                                      <Field label="Filter medication catalog" htmlFor="med-catalog-filter">
                                        <input
                                          id="med-catalog-filter"
                                          className="input"
                                          placeholder="Type generic name, brand, code, or strength..."
                                          value={medSearch}
                                          onChange={(e) => setMedSearch(e.target.value)}
                                        />
                                      </Field>
                                      <Field label="Medication (Name & Strength)" htmlFor="med-select" required>
                                        <select
                                          id="med-select"
                                          className="select"
                                          value={medBuilder.medicine_id}
                                          onChange={(e) => handleSelectMedicine(e.target.value)}
                                        >
                                          <option value="">Select medication...</option>
                                          {filteredFormulary.map((m) => (
                                            <option key={m.id} value={m.id}>
                                              {m.generic_name}
                                              {m.brand_name ? ` (${m.brand_name})` : ""}
                                              {m.strength ? ` — ${m.strength}` : ""} · {m.dosage_form}
                                            </option>
                                          ))}
                                        </select>
                                      </Field>

                                      <Field label="Dosage per administration" htmlFor="med-dosage-amt" required>
                                        <input
                                          id="med-dosage-amt"
                                          className="input"
                                          placeholder="e.g. 1, 2, 5, 500"
                                          value={medBuilder.dosage_amount}
                                          onChange={(e) => setMedBuilder((b) => ({ ...b, dosage_amount: e.target.value }))}
                                        />
                                      </Field>
                                      <Field label="Dosage unit" htmlFor="med-dosage-unit" required>
                                        <select
                                          id="med-dosage-unit"
                                          className="select"
                                          value={medBuilder.dosage_unit}
                                          onChange={(e) => setMedBuilder((b) => ({ ...b, dosage_unit: e.target.value }))}
                                        >
                                          <option value="">Select unit...</option>
                                          {DOSAGE_UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
                                          {medBuilder.dosage_unit && !DOSAGE_UNITS.includes(medBuilder.dosage_unit) && (
                                            <option value={medBuilder.dosage_unit}>{medBuilder.dosage_unit}</option>
                                          )}
                                        </select>
                                      </Field>

                                      <Field label="Route" htmlFor="med-route">
                                        <select
                                          id="med-route"
                                          className="select"
                                          value={medBuilder.route}
                                          onChange={(e) => setMedBuilder((b) => ({ ...b, route: e.target.value }))}
                                        >
                                          <option value="">Select route...</option>
                                          {ROUTES.map((r) => <option key={r} value={r}>{r}</option>)}
                                        </select>
                                      </Field>
                                      <Field label="Frequency" htmlFor="med-frequency" required>
                                        <select
                                          id="med-frequency"
                                          className="select"
                                          value={medBuilder.frequency}
                                          onChange={(e) => setMedBuilder((b) => ({ ...b, frequency: e.target.value }))}
                                        >
                                          <option value="">Select frequency...</option>
                                          {FREQUENCY_OPTIONS.map((f) => <option key={f} value={f}>{f}</option>)}
                                          <option value="__custom__">Custom frequency...</option>
                                        </select>
                                      </Field>

                                      {medBuilder.frequency === "__custom__" && (
                                        <div className="full">
                                          <Field label="Custom frequency" htmlFor="med-custom-freq" required>
                                            <input
                                              id="med-custom-freq"
                                              className="input"
                                              placeholder="Enter custom schedule..."
                                              value={medBuilder.custom_frequency}
                                              onChange={(e) => setMedBuilder((b) => ({ ...b, custom_frequency: e.target.value }))}
                                            />
                                          </Field>
                                        </div>
                                      )}

                                      <Field label="Duration (days)" htmlFor="med-duration">
                                        <input
                                          id="med-duration"
                                          type="number"
                                          min="1"
                                          step="1"
                                          className="input"
                                          placeholder="e.g. 5"
                                          value={medBuilder.duration_days}
                                          onChange={(e) => setMedBuilder((b) => ({ ...b, duration_days: e.target.value }))}
                                        />
                                      </Field>
                                      <Field label="Total quantity to dispense" htmlFor="med-quantity" required>
                                        <input
                                          id="med-quantity"
                                          type="number"
                                          min="0.001"
                                          step="any"
                                          className="input"
                                          placeholder="e.g. 10"
                                          value={medBuilder.quantity}
                                          onChange={(e) => setMedBuilder((b) => ({ ...b, quantity: e.target.value }))}
                                        />
                                      </Field>

                                      <div className="full">
                                        <Field label="Additional instructions" htmlFor="med-instructions">
                                          <input
                                            id="med-instructions"
                                            className="input"
                                            placeholder="e.g. Take after meals with water"
                                            value={medBuilder.instructions}
                                            onChange={(e) => setMedBuilder((b) => ({ ...b, instructions: e.target.value }))}
                                          />
                                        </Field>
                                      </div>
                                    </div>

                                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                                      <Field label="General prescription notes (optional)" htmlFor="rx-general-notes">
                                        <input
                                          id="rx-general-notes"
                                          className="input"
                                          placeholder="General remarks for pharmacist..."
                                          value={prescriptionNotes}
                                          onChange={(e) => setPrescriptionNotes(e.target.value)}
                                        />
                                      </Field>
                                      <div className="row-actions" style={{ marginLeft: "auto" }}>
                                        {editingMedIndex !== null && (
                                          <button
                                            type="button"
                                            className="btn btn-light btn-sm"
                                            onClick={() => { setEditingMedIndex(null); setMedBuilder(EMPTY_MED_BUILDER); setMedFormError(""); }}
                                          >
                                            Cancel edit
                                          </button>
                                        )}
                                        <button
                                          type="button"
                                          className="btn btn-primary btn-sm"
                                          onClick={handleAddOrUpdateMedication}
                                        >
                                          <i className={`bi ${editingMedIndex !== null ? "bi-check2" : "bi-plus-lg"}`} />
                                          {editingMedIndex !== null ? "Update Medication" : "Add Medication"}
                                        </button>
                                      </div>
                                    </div>
                                  </>
                                )}
                              </div>
                            )}
                          </>
                        )}
                      </section>

                      {/* SECTION C: Laboratory Investigations */}
                      <section className="subcard" aria-labelledby="sec-labs-heading">
                        <div className="card-head" style={{ marginBottom: 10 }}>
                          <div>
                            <h3 id="sec-labs-heading" className="section-title">C. Laboratory Investigations (Optional)</h3>
                            <p className="cell-sub">Explicitly select tests from the laboratory catalog with priority and preparation notes.</p>
                          </div>
                          <span className="badge badge-neutral">
                            {stagedLabs.length} staged · {labOrders.reduce((n, o) => n + (o.items?.length || 0), 0)} submitted
                          </span>
                        </div>

                        {labOrders.length > 0 && (
                          <div style={{ marginBottom: 14 }}>
                            <strong style={{ display: "block", fontSize: 13, marginBottom: 6 }}>Submitted Laboratory Orders for Visit {selectedVisit.visit_id}</strong>
                            <div className="table-wrap" role="region" aria-label="Submitted laboratory orders" tabIndex={0}>
                              <table className="table-compact" aria-label="Submitted laboratory orders">
                                <thead>
                                  <tr>
                                    <th scope="col">Order #</th>
                                    <th scope="col">Test</th>
                                    <th scope="col">Priority</th>
                                    <th scope="col">Instructions</th>
                                    <th scope="col">Ordered</th>
                                    <th scope="col">Status</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {labOrders.flatMap((order) =>
                                    (order.items || []).map((item) => (
                                      <tr key={item.item_id}>
                                        <th scope="row" className="cell-strong">{order.order_code}</th>
                                        <td>{item.test_code} — {item.test_name}</td>
                                        <td><StatusBadge value={item.priority || "Routine"} /></td>
                                        <td>{item.instructions || "—"}</td>
                                        <td>{formatDateTime(item.ordered_at)}</td>
                                        <td><StatusBadge value={item.status} /></td>
                                      </tr>
                                    )),
                                  )}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        )}

                        {stagedLabs.length > 0 && (
                          <div style={{ marginBottom: 14 }}>
                            <strong style={{ display: "block", fontSize: 13, marginBottom: 6 }}>Staged Laboratory Tests (Will Submit on Finalize)</strong>
                            <div className="table-wrap" role="region" aria-label="Staged laboratory tests" tabIndex={0}>
                              <table className="table-compact" aria-label="Staged laboratory tests">
                                <thead>
                                  <tr>
                                    <th scope="col">Test</th>
                                    <th scope="col">Specimen</th>
                                    <th scope="col">Priority</th>
                                    <th scope="col">Instructions / Prep Notes</th>
                                    <th scope="col">Status</th>
                                    <th scope="col">Action</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {stagedLabs.map((item) => (
                                    <tr key={item.test_id}>
                                      <th scope="row" className="cell-strong">{item.test_code} — {item.test_name}</th>
                                      <td>{item.specimen_type}</td>
                                      <td>
                                        <select
                                          className="select"
                                          aria-label={`Staged priority for ${item.test_name}`}
                                          value={item.priority}
                                          onChange={(e) => updateStagedLab(item.test_id, "priority", e.target.value)}
                                        >
                                          {LAB_PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                                        </select>
                                      </td>
                                      <td>
                                        <input
                                          className="input"
                                          aria-label={`Staged instructions for ${item.test_name}`}
                                          placeholder="Preparation notes..."
                                          value={item.instructions}
                                          onChange={(e) => updateStagedLab(item.test_id, "instructions", e.target.value)}
                                        />
                                      </td>
                                      <td><StatusBadge value="Staged" /></td>
                                      <td>
                                        <IconButton icon="bi-trash" tone="danger" title="Remove staged test" onClick={() => removeStagedLab(item.test_id)} />
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          </div>
                        )}

                        {stagedLabs.length === 0 && labOrders.length === 0 && (
                          <p className="cell-sub" style={{ marginBottom: isDraftConsult ? 12 : 0 }}>
                            No laboratory investigations ordered for this visit.
                          </p>
                        )}

                        {isDraftConsult && (
                          <div className="card" style={{ padding: 16 }}>
                            <Alert>{labStageError}</Alert>
                            {catalog.length === 0 ? (
                              <Alert type="warning">
                                No active laboratory tests are configured in the catalog yet.
                              </Alert>
                            ) : (
                              <>
                                <div className="form-grid">
                                  <Field label="Filter lab catalog" htmlFor="lab-catalog-filter">
                                    <input
                                      id="lab-catalog-filter"
                                      className="input"
                                      placeholder="Search test code, name, or specimen..."
                                      value={labSearch}
                                      onChange={(e) => setLabSearch(e.target.value)}
                                    />
                                  </Field>
                                  <Field label="Laboratory Test" htmlFor="lab-test-select">
                                    <select
                                      id="lab-test-select"
                                      className="select"
                                      value={labPickId}
                                      onChange={(e) => setLabPickId(e.target.value)}
                                    >
                                      <option value="">Select laboratory test...</option>
                                      {availableLabTests.map((t) => (
                                        <option key={t.id} value={t.id}>
                                          {t.code} — {t.name} ({t.specimen_type})
                                        </option>
                                      ))}
                                    </select>
                                  </Field>
                                  <Field label="Priority" htmlFor="lab-test-priority">
                                    <select
                                      id="lab-test-priority"
                                      className="select"
                                      value={labPickPriority}
                                      onChange={(e) => setLabPickPriority(e.target.value)}
                                    >
                                      {LAB_PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
                                    </select>
                                  </Field>
                                  <Field label="Preparation / Test Instructions" htmlFor="lab-test-instr">
                                    <input
                                      id="lab-test-instr"
                                      className="input"
                                      placeholder="e.g. Fasting 8 hours, morning sample"
                                      value={labPickInstructions}
                                      onChange={(e) => setLabPickInstructions(e.target.value)}
                                    />
                                  </Field>
                                </div>
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                                  <Field label="General lab clinical notes (optional)" htmlFor="lab-general-clinical-notes">
                                    <input
                                      id="lab-general-clinical-notes"
                                      className="input"
                                      placeholder="Clinical indication for laboratory team..."
                                      value={labClinicalNotes}
                                      onChange={(e) => setLabClinicalNotes(e.target.value)}
                                    />
                                  </Field>
                                  <button type="button" className="btn btn-primary btn-sm" style={{ marginLeft: "auto" }} onClick={handleStageLabTest}>
                                    <i className="bi bi-plus-lg" /> Add Test to Order
                                  </button>
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </section>

                      {/* ACTION FOOTER */}
                      {isWithDoctor && (
                        <div className="consultation-actions">
                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginRight: "auto" }}>
                            {DOCTOR_STAGE_TARGETS.map((target) => (
                              <button
                                key={target}
                                type="button"
                                className="btn btn-light btn-sm"
                                disabled={saving || completeBusy}
                                onClick={() => setStageModal(target)}
                              >
                                <i className="bi bi-arrow-right-circle" /> Send to {target}
                              </button>
                            ))}
                          </div>

                          {isDraftConsult && (
                            <>
                              <button
                                type="button"
                                className="btn btn-light"
                                disabled={saving || completeBusy}
                                onClick={saveDraft}
                              >
                                {saving ? <Spinner small /> : <i className="bi bi-save" />} Save Draft
                              </button>
                              <button
                                type="button"
                                className="btn btn-primary"
                                disabled={saving || completeBusy}
                                onClick={() => { setCompleteError(""); setConfirmComplete(true); }}
                              >
                                Review &amp; Finalize Consultation <i className="bi bi-check2-circle" />
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <EmptyState icon="bi-journal-x" title="No consultation record">
                      No consultation draft has been started for this visit yet.
                    </EmptyState>
                  )}
                </TabPanel>
              )}

              {workspaceTab === "lab" && (
                <TabPanel prefix="consult-ws" tabKey="lab">
                  <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                    <div className="card-head" style={{ marginBottom: 0 }}>
                      <div>
                        <h2>Laboratory Orders &amp; Finalized Reports</h2>
                        <p>Submit immediate lab orders while keeping the consultation in Draft, track specimen progress, and review finalized reports.</p>
                      </div>
                      {isWithDoctor && (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => setLabModal({ mode: "create" })}
                        >
                          <i className="bi bi-plus-lg" /> Immediate Lab Order
                        </button>
                      )}
                    </div>

                    {labReports.length > 0 && (
                      <div className="subcard">
                        <h3 className="section-title" style={{ marginBottom: 8 }}>Finalized Reports</h3>
                        <div className="table-wrap" role="region" aria-label="Finalized laboratory reports for this visit" tabIndex={0}>
                          <table className="table-compact" aria-label="Finalized laboratory reports for this visit">
                            <thead>
                              <tr><th scope="col">Report #</th><th scope="col">Order #</th><th scope="col">Tests</th><th scope="col">Status</th><th scope="col">Finalized</th><th scope="col">Action</th></tr>
                            </thead>
                            <tbody>
                              {labReports.map((r) => (
                                <tr key={r.report_id}>
                                  <th scope="row" className="cell-strong">{r.report_code}</th>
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
                      <EmptyState icon="bi-eyedropper" title="No submitted laboratory orders">
                        No lab tests have been submitted for this visit yet.
                      </EmptyState>
                    ) : (
                      labOrders.map((order) => (
                        <div key={order.order_id} className="subcard">
                          <div className="card-head" style={{ marginBottom: 8 }}>
                            <div>
                              <strong>{order.order_code}</strong>
                              <span className="cell-sub">
                                Ordered {formatDateTime(order.created_at)}
                                {order.ordered_by_name ? ` by ${order.ordered_by_name}` : ""}
                                {order.clinical_notes ? ` · ${order.clinical_notes}` : ""}
                              </span>
                            </div>
                            <div className="row-actions">
                              {order.report_id && (
                                <button type="button" className="btn btn-light btn-sm" onClick={() => setViewReportId(order.report_id)}>
                                  Open Report ({order.report_code})
                                </button>
                              )}
                              {!order.report_id && isWithDoctor && (
                                <button type="button" className="btn btn-light btn-sm" onClick={() => setLabModal({ mode: "add", order })}>
                                  <i className="bi bi-plus-lg" /> Add Tests
                                </button>
                              )}
                            </div>
                          </div>

                          <div className="table-wrap" role="region" aria-label={`Laboratory tests for order ${order.order_code}`} tabIndex={0}>
                            <table className="table-compact" aria-label={`Laboratory tests for order ${order.order_code}`}>
                              <thead>
                                <tr>
                                  <th scope="col">Code</th>
                                  <th scope="col">Test</th>
                                  <th scope="col">Priority</th>
                                  <th scope="col">Instructions</th>
                                  <th scope="col">Status</th>
                                  <th scope="col">Sample</th>
                                  <th scope="col">Action</th>
                                </tr>
                              </thead>
                              <tbody>
                                {order.items.map((item) => (
                                  <tr key={item.item_id}>
                                    <th scope="row" className="cell-strong">{item.test_code}</th>
                                    <td>{item.test_name}</td>
                                    <td><StatusBadge value={item.priority || "Routine"} /></td>
                                    <td>{item.instructions || "—"}</td>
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
                </TabPanel>
              )}

              {workspaceTab === "patient" && (
                <TabPanel prefix="consult-ws" tabKey="patient">
                  <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                    <dl className="detail-list">
                      <div><dt>Patient Name</dt><dd>{selectedVisit.patient_name}</dd></div>
                      <div><dt>Patient ID</dt><dd>{selectedVisit.patient_business_id}</dd></div>
                      <div><dt>Visit ID</dt><dd>{selectedVisit.visit_id}</dd></div>
                      <div><dt>Priority</dt><dd><StatusBadge value={selectedVisit.priority} /></dd></div>
                      <div><dt>Visit Created</dt><dd>{formatDateTime(selectedVisit.created_at)}</dd></div>
                      <div><dt>Current Stage</dt><dd><StatusBadge value={currentVisitStatus} /></dd></div>
                    </dl>

                    <div>
                      <h3 className="section-title" style={{ marginBottom: 8 }}>Patient&apos;s Visits With You</h3>
                      {patientHistory.length === 0 ? (
                        <p className="cell-sub">No prior visits recorded with you.</p>
                      ) : (
                        <div className="table-wrap" role="region" aria-label="Patient's visits with you" tabIndex={0}>
                          <table className="table-compact" aria-label="Patient's visits with you">
                            <thead><tr><th scope="col">Visit ID</th><th scope="col">Priority</th><th scope="col">Status</th><th scope="col">Created</th><th scope="col">Closed</th></tr></thead>
                            <tbody>
                              {patientHistory.map((h) => (
                                <tr key={h.visit_id}>
                                  <th scope="row" className="cell-strong">{h.visit_id}</th>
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
                </TabPanel>
              )}
            </>
          )}
        </section>
      </div>

      {confirmComplete && selectedVisit && (
        <Modal
          title="Review & Finalize Consultation"
          subtitle={`${selectedVisit.patient_name} (${selectedVisit.patient_business_id}) · Visit ${selectedVisit.visit_id}`}
          size="lg"
          onClose={() => { if (!completeBusy) { setConfirmComplete(false); setCompleteError(""); } }}
          busy={completeBusy}
          footer={
            <>
              <button
                type="button"
                className="btn btn-light"
                disabled={completeBusy}
                onClick={() => { setConfirmComplete(false); setCompleteError(""); }}
              >
                Back to editing
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={completeBusy}
                onClick={finalizeConsultation}
              >
                {completeBusy && <Spinner small />} Confirm &amp; Finalize
              </button>
            </>
          }
        >
          <Alert>{completeError}</Alert>
          <div className="subcard">
            <strong>Order &amp; Routing Summary</strong>
            <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>
              <li>
                <strong>Medications to issue to Pharmacy:</strong>{" "}
                {medDraftItems.length > 0
                  ? `${medDraftItems.length} item(s) (${medDraftItems.map((m) => m.medicine_name).join(", ")})`
                  : "None (no pharmacy task will be created)"}
              </li>
              <li>
                <strong>New laboratory tests to submit:</strong>{" "}
                {stagedLabs.length > 0
                  ? `${stagedLabs.length} test(s) (${stagedLabs.map((t) => `${t.test_code} [${t.priority}]`).join(", ")})`
                  : "None"}
              </li>
              <li>
                <strong>Next visit stage after finalization:</strong>{" "}
                <StatusBadge value={predictedNextStage} />
              </li>
            </ul>
          </div>

          {stagedLabs.length === 0 && pendingExistingLabCount === 0 && medDraftItems.length === 0 && !hasSubmittedRx && (
            <Field
              label="When no medications or lab orders are pending, route visit to:"
              htmlFor="finalize-no-order-stage"
            >
              <select
                id="finalize-no-order-stage"
                className="select"
                value={noOrderStage}
                onChange={(e) => setNoOrderStage(e.target.value)}
              >
                <option value="Printing">Printing Queue (print consultation visit slip)</option>
                <option value="Completed">Completed (close visit immediately)</option>
              </select>
            </Field>
          )}
        </Modal>
      )}

      {stageModal && selectedVisit && (
        <TransitionVisitModal
          visit={selectedVisit}
          fixedTarget={stageModal}
          title={`Send Visit to ${stageModal}`}
          subtitle={`Visit ${selectedVisit.visit_id} · Saves any clinical draft and moves visit stage.`}
          confirmLabel={`Send to ${stageModal}`}
          reasonLabel="Handoff note (optional)"
          reasonPlaceholder={`Optional instructions for ${stageModal}...`}
          reasonRows={3}
          onClose={() => setStageModal(null)}
          onConfirm={async ({ status, reason }) => {
            if (consultation?.status === "Draft") {
              await api(`/consultations/visits/${encodeURIComponent(selectedVisit.visit_id)}/orders-draft`, {
                method: "PUT",
                body: {
                  ...form,
                  prescription_notes: prescriptionNotes.trim() || null,
                  medications: buildMedicationsPayload(),
                },
              });
            }
            await api(`/patients/visits/${encodeURIComponent(selectedVisit.visit_id)}/status`, {
              method: "PATCH",
              body: { status, reason },
            });
          }}
          onSuccess={async ({ status }) => {
            toast.success(`Visit ${selectedVisit.visit_id} moved to ${status}.`);
            setStageModal(null);
            setSelectedVisit(null);
            setConsultation(null);
            await loadQueue();
          }}
        />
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
