import { useCallback, useEffect, useMemo, useState } from "react";
import { api, buildQuery, fetchAll } from "../api/client";
import { useAuth } from "../auth/AuthContext";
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
import { ROLES } from "../config";
import { formatCurrency, formatDateTime } from "../lib/format";

function CollectSampleModal({ selectedItems, onClose, onSaved }) {
  const uniqueTypes = [...new Set(selectedItems.map((i) => i.specimen_type))];
  const [specimenType, setSpecimenType] = useState(uniqueTypes.length === 1 ? uniqueTypes[0] : "");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (uniqueTypes.length > 1 && !specimenType.trim()) {
      return setError("Selected tests have different specimen types. Specify a shared specimen type or collect them separately.");
    }
    setBusy(true);
    try {
      const sample = await api("/laboratory/samples", {
        method: "POST",
        body: {
          item_ids: selectedItems.map((i) => i.item_id),
          specimen_type: specimenType.trim() || null,
          notes: notes.trim() || null,
        },
      });
      await onSaved(`Sample ${sample.sample_code} collected for ${sample.item_ids.length} test(s).`);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Collect Specimen"
      subtitle={`${selectedItems.length} test item(s) · Visit ${selectedItems[0]?.visit_id}`}
      size="md"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="collect-sample-form" className="btn btn-primary" disabled={busy}>
            {busy && <Spinner small />} Confirm Collection
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <div className="subcard">
        <strong>Tests included:</strong>
        <ul style={{ margin: "6px 0 0 18px", padding: 0 }}>
          {selectedItems.map((i) => (
            <li key={i.item_id}>{i.test_code} — {i.test_name} ({i.specimen_type})</li>
          ))}
        </ul>
      </div>
      <form id="collect-sample-form" onSubmit={submit}>
        <Field label="Specimen Type" htmlFor="smp-type" hint={uniqueTypes.length > 1 ? "Required when combining different specimen types." : "Pre-filled from test definition."}>
          <input id="smp-type" className="input" value={specimenType} onChange={(e) => setSpecimenType(e.target.value)} />
        </Field>
        <Field label="Collection Notes (optional)" htmlFor="smp-notes">
          <textarea id="smp-notes" className="textarea" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}

function ResultEntryModal({ queueItem, onClose, onSaved }) {
  const [rows, setRows] = useState([
    { analyte_code: queueItem.test_code, analyte_name: queueItem.test_name, result_value: "", unit: "", reference_range: "", abnormal_flag: "", notes: "" },
  ]);
  const [loadingExisting, setLoadingExisting] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setLoadingExisting(true);
    api(`/laboratory/orders/${queueItem.order_id}`)
      .then((order) => {
        const match = order.items?.find((i) => i.item_id === queueItem.item_id);
        if (match?.results?.length) {
          setRows(
            match.results.map((r) => ({
              analyte_code: r.analyte_code,
              analyte_name: r.analyte_name,
              result_value: r.result_value,
              unit: r.unit || "",
              reference_range: r.reference_range || "",
              abnormal_flag: r.abnormal_flag === true ? "true" : r.abnormal_flag === false ? "false" : "",
              notes: r.notes || "",
            })),
          );
        }
      })
      .catch(() => {})
      .finally(() => setLoadingExisting(false));
  }, [queueItem.order_id, queueItem.item_id]);

  function addRow() {
    setRows((r) => [...r, { analyte_code: "", analyte_name: "", result_value: "", unit: "", reference_range: "", abnormal_flag: "", notes: "" }]);
  }

  function updateRow(idx, key, val) {
    setRows((prev) => prev.map((row, i) => (i === idx ? { ...row, [key]: val } : row)));
  }

  function removeRow(idx) {
    setRows((prev) => prev.filter((_, i) => i !== idx));
  }

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (rows.length === 0) return setError("Add at least one analyte result.");
    const payloadRows = [];
    const seenCodes = new Set();
    for (let i = 0; i < rows.length; i += 1) {
      const r = rows[i];
      const code = r.analyte_code.trim();
      const name = r.analyte_name.trim();
      const val = r.result_value.trim();
      if (!code || !name || !val) {
        return setError(`Analyte #${i + 1}: code, name, and result value are required.`);
      }
      if (seenCodes.has(code.toLowerCase())) {
        return setError(`Duplicate analyte code "${code}".`);
      }
      seenCodes.add(code.toLowerCase());
      payloadRows.push({
        analyte_code: code,
        analyte_name: name,
        result_value: val,
        unit: r.unit.trim() || null,
        reference_range: r.reference_range.trim() || null,
        abnormal_flag: r.abnormal_flag === "true" ? true : r.abnormal_flag === "false" ? false : null,
        notes: r.notes.trim() || null,
      });
    }

    setBusy(true);
    try {
      await api(`/laboratory/items/${queueItem.item_id}/results`, {
        method: "PUT",
        body: { results: payloadRows },
      });
      await onSaved(`Results submitted for ${queueItem.test_code} (${queueItem.patient_name}).`);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Enter Results — ${queueItem.test_code}`}
      subtitle={`${queueItem.test_name} · ${queueItem.patient_name} (${queueItem.patient_id}) · Sample ${queueItem.sample_code || "—"}`}
      size="xl"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="lab-results-form" className="btn btn-primary" disabled={busy || loadingExisting}>
            {busy && <Spinner small />} Submit for Verification
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      {queueItem.status === "Reverification Requested" && (
        <Alert type="warning">
          Pathologist requested re-verification. Submitting new analyte values will overwrite the previous unfinalized values.
        </Alert>
      )}
      {loadingExisting ? (
        <LoadingBlock text="Loading previous values..." />
      ) : (
        <form id="lab-results-form" onSubmit={submit} noValidate>
          <div className="card-head" style={{ marginBottom: 10 }}>
            <div>
              <h2>Analyte Results</h2>
              <p>Enter the complete result set for this test item.</p>
            </div>
            <button type="button" className="btn btn-light btn-sm" onClick={addRow}>
              <i className="bi bi-plus-lg" /> Add analyte
            </button>
          </div>
          {rows.map((row, idx) => (
            <div key={idx} className="subcard" style={{ marginBottom: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                <strong>Analyte #{idx + 1}</strong>
                {rows.length > 1 && (
                  <IconButton icon="bi-trash" tone="danger" title="Remove analyte" onClick={() => removeRow(idx)} />
                )}
              </div>
              <div className="form-grid">
                <Field label="Analyte code" htmlFor={`ac-${idx}`} required>
                  <input id={`ac-${idx}`} className="input" value={row.analyte_code} onChange={(e) => updateRow(idx, "analyte_code", e.target.value)} />
                </Field>
                <Field label="Analyte name" htmlFor={`an-${idx}`} required>
                  <input id={`an-${idx}`} className="input" value={row.analyte_name} onChange={(e) => updateRow(idx, "analyte_name", e.target.value)} />
                </Field>
                <Field label="Result value" htmlFor={`rv-${idx}`} required>
                  <input id={`rv-${idx}`} className="input" value={row.result_value} onChange={(e) => updateRow(idx, "result_value", e.target.value)} />
                </Field>
                <Field label="Unit" htmlFor={`ru-${idx}`}>
                  <input id={`ru-${idx}`} className="input" placeholder="e.g. g/dL, mg/dL" value={row.unit} onChange={(e) => updateRow(idx, "unit", e.target.value)} />
                </Field>
                <Field label="Reference range" htmlFor={`rr-${idx}`}>
                  <input id={`rr-${idx}`} className="input" placeholder="e.g. 12.0 - 16.0" value={row.reference_range} onChange={(e) => updateRow(idx, "reference_range", e.target.value)} />
                </Field>
                <Field label="Abnormal flag" htmlFor={`af-${idx}`}>
                  <select id={`af-${idx}`} className="select" value={row.abnormal_flag} onChange={(e) => updateRow(idx, "abnormal_flag", e.target.value)}>
                    <option value="">Unspecified</option>
                    <option value="false">Normal</option>
                    <option value="true">Abnormal</option>
                  </select>
                </Field>
                <div className="full">
                  <Field label="Notes (optional)" htmlFor={`rn-${idx}`}>
                    <input id={`rn-${idx}`} className="input" value={row.notes} onChange={(e) => updateRow(idx, "notes", e.target.value)} />
                  </Field>
                </div>
              </div>
            </div>
          ))}
        </form>
      )}
    </Modal>
  );
}

function LabTestFormModal({ test, departments, user, onClose, onSaved }) {
  const editing = Boolean(test);
  const isLabAssistant = user.role === ROLES.LAB_ASSISTANT;
  const [form, setForm] = useState({
    code: test?.code || "",
    name: test?.name || "",
    category: test?.category || "",
    specimen_type: test?.specimen_type || "",
    description: test?.description || "",
    department_id: test?.department_id ? String(test.department_id) : isLabAssistant && user.department_id ? String(user.department_id) : "",
    fee: test ? String(test.fee) : "0.00",
    estimated_tat_minutes: test?.estimated_tat_minutes ? String(test.estimated_tat_minutes) : "",
    is_active: test ? test.is_active : true,
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (!editing && !form.code.trim()) return setError("Test code is required.");
    if (!form.name.trim()) return setError("Test name is required.");
    if (!form.specimen_type.trim()) return setError("Specimen type is required.");
    if (!Number(form.department_id)) return setError("Please select a department.");
    const feeVal = Number(form.fee);
    if (Number.isNaN(feeVal) || feeVal < 0) return setError("Fee must be 0 or greater.");
    const tatVal = form.estimated_tat_minutes.trim() ? Number(form.estimated_tat_minutes) : null;
    if (tatVal !== null && (Number.isNaN(tatVal) || tatVal <= 0 || !Number.isInteger(tatVal))) {
      return setError("Estimated TAT must be a positive whole number of minutes.");
    }

    setBusy(true);
    try {
      if (editing) {
        await api(`/laboratory/tests/${test.id}`, {
          method: "PATCH",
          body: {
            name: form.name.trim(),
            category: form.category.trim() || null,
            specimen_type: form.specimen_type.trim(),
            description: form.description.trim() || null,
            department_id: Number(form.department_id),
            fee: feeVal.toFixed(2),
            estimated_tat_minutes: tatVal,
            is_active: form.is_active,
          },
        });
        await onSaved("Laboratory test updated.");
      } else {
        await api("/laboratory/tests", {
          method: "POST",
          body: {
            code: form.code.trim().toUpperCase(),
            name: form.name.trim(),
            category: form.category.trim() || null,
            specimen_type: form.specimen_type.trim(),
            description: form.description.trim() || null,
            department_id: Number(form.department_id),
            fee: feeVal.toFixed(2),
            estimated_tat_minutes: tatVal,
          },
        });
        await onSaved("Laboratory test created.");
      }
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={editing ? `Edit Test ${test.code}` : "Add Laboratory Test"}
      size="lg"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="lab-test-form" className="btn btn-primary" disabled={busy}>
            {busy && <Spinner small />} {editing ? "Save Changes" : "Create Test"}
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <form id="lab-test-form" onSubmit={submit} noValidate>
        <div className="form-grid">
          <Field label="Test code" htmlFor="lt-code" required>
            <input id="lt-code" className="input" disabled={editing} value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))} />
          </Field>
          <Field label="Test name" htmlFor="lt-name" required>
            <input id="lt-name" className="input" value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
          </Field>
          <Field label="Category" htmlFor="lt-cat">
            <input id="lt-cat" className="input" placeholder="e.g. Hematology" value={form.category} onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))} />
          </Field>
          <Field label="Specimen type" htmlFor="lt-spec" required>
            <input id="lt-spec" className="input" placeholder="e.g. Whole Blood (EDTA)" value={form.specimen_type} onChange={(e) => setForm((f) => ({ ...f, specimen_type: e.target.value }))} />
          </Field>
          <Field label="Department" htmlFor="lt-dept" required>
            {isLabAssistant ? (
              <input id="lt-dept" className="input" disabled value={`Department #${form.department_id}`} />
            ) : (
              <select id="lt-dept" className="select" value={form.department_id} onChange={(e) => setForm((f) => ({ ...f, department_id: e.target.value }))}>
                <option value="">Select department</option>
                {departments.filter((d) => d.is_active || d.id === Number(form.department_id)).map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            )}
          </Field>
          <Field label="Fee (PKR)" htmlFor="lt-fee" required>
            <input id="lt-fee" type="number" min="0" step="0.01" className="input" value={form.fee} onChange={(e) => setForm((f) => ({ ...f, fee: e.target.value }))} />
          </Field>
          <Field label="Estimated TAT (minutes)" htmlFor="lt-tat">
            <input id="lt-tat" type="number" min="1" step="1" className="input" value={form.estimated_tat_minutes} onChange={(e) => setForm((f) => ({ ...f, estimated_tat_minutes: e.target.value }))} />
          </Field>
          {editing && (
            <Field label="Status" htmlFor="lt-active">
              <select id="lt-active" className="select" value={String(form.is_active)} onChange={(e) => setForm((f) => ({ ...f, is_active: e.target.value === "true" }))}>
                <option value="true">Active</option>
                <option value="false">Inactive</option>
              </select>
            </Field>
          )}
          <div className="full">
            <Field label="Description" htmlFor="lt-desc">
              <textarea id="lt-desc" className="textarea" rows={2} value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} />
            </Field>
          </div>
        </div>
      </form>
    </Modal>
  );
}

function VerifyOrderModal({ orderId, onClose, onChanged }) {
  const toast = useToast();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reverifyItem, setReverifyItem] = useState(null);
  const [reverifyReason, setReverifyReason] = useState("");
  const [confirmFinalize, setConfirmFinalize] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setOrder(await api(`/laboratory/orders/${orderId}`));
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    load();
  }, [load]);

  async function submitReverify(event) {
    event.preventDefault();
    if (reverifyReason.trim().length < 3) {
      return setError("Enter a re-verification reason (at least 3 characters).");
    }
    setBusy(true);
    setError("");
    try {
      const updated = await api(`/laboratory/items/${reverifyItem.item_id}/reverify`, {
        method: "POST",
        body: { reason: reverifyReason.trim() },
      });
      setOrder(updated);
      setReverifyItem(null);
      setReverifyReason("");
      toast.info(`Sent ${reverifyItem.test_code} back for re-verification.`);
      await onChanged();
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function finalizeOrder() {
    setBusy(true);
    setError("");
    try {
      const report = await api(`/laboratory/orders/${orderId}/finalize`, { method: "POST" });
      setConfirmFinalize(false);
      toast.success(`Report ${report.report_code} finalized!`);
      await onChanged(report.report_id);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  const activeItems = order?.items?.filter((i) => i.status !== "Cancelled") || [];
  const allReady = activeItems.length > 0 && activeItems.every((i) => i.status === "Pending Verification");

  return (
    <Modal
      title={order ? `Verify Order ${order.order_code}` : "Verify Laboratory Order"}
      subtitle={order ? `${order.patient_name} (${order.patient_id}) · Visit ${order.visit_id}` : ""}
      size="xl"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Close</button>
          {order && !order.report_id && allReady && (
            <button type="button" className="btn btn-primary" onClick={() => setConfirmFinalize(true)} disabled={busy}>
              <i className="bi bi-patch-check" /> Finalize &amp; Issue Report
            </button>
          )}
        </>
      }
    >
      <Alert>{error}</Alert>
      {loading ? (
        <LoadingBlock text="Loading order and results..." />
      ) : order && (
        <>
          {order.clinical_notes && (
            <div className="subcard">
              <strong>Ordering Doctor Notes:</strong> {order.clinical_notes}
            </div>
          )}

          {order.items.map((item) => (
            <div key={item.item_id} className="subcard">
              <div className="card-head" style={{ marginBottom: 8 }}>
                <div>
                  <strong>{item.test_code} — {item.test_name}</strong>
                  <span className="cell-sub">Specimen: {item.specimen_type} {item.sample_code ? `· Sample ${item.sample_code}` : ""}</span>
                </div>
                <div className="row-actions">
                  <StatusBadge value={item.status} />
                  {item.status === "Pending Verification" && (
                    <button
                      type="button"
                      className="btn btn-light btn-sm"
                      onClick={() => { setReverifyItem(item); setReverifyReason(""); }}
                    >
                      <i className="bi bi-arrow-repeat" /> Request Reverification
                    </button>
                  )}
                </div>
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
                <p className="cell-sub">No results entered yet for this test.</p>
              )}
            </div>
          ))}

          {reverifyItem && (
            <form className="subcard" onSubmit={submitReverify}>
              <h3 className="section-title" style={{ marginBottom: 8 }}>Request Re-verification: {reverifyItem.test_code}</h3>
              <Field label="Reason for Lab Assistant" htmlFor="rev-reason" required>
                <textarea id="rev-reason" className="textarea" rows={2} value={reverifyReason} onChange={(e) => setReverifyReason(e.target.value)} />
              </Field>
              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                <button type="button" className="btn btn-light btn-sm" onClick={() => setReverifyItem(null)} disabled={busy}>Cancel</button>
                <button type="submit" className="btn btn-danger btn-sm" disabled={busy}>
                  {busy && <Spinner small />} Send for Re-verification
                </button>
              </div>
            </form>
          )}

          {confirmFinalize && (
            <ConfirmDialog
              title="Finalize Laboratory Report?"
              message={`All ${activeItems.length} active test(s) are pending verification. Finalizing will generate an official laboratory report and make results visible to the ordering doctor.`}
              confirmLabel="Finalize Report"
              busy={busy}
              error={error}
              onConfirm={finalizeOrder}
              onCancel={() => setConfirmFinalize(false)}
            />
          )}
        </>
      )}
    </Modal>
  );
}

function ReportAndCorrectionModal({ reportId, correction, userRole, onClose, onChanged }) {
  const toast = useToast();
  const [report, setReport] = useState(null);
  const [revisions, setRevisions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [comment, setComment] = useState("");
  const [commentBusy, setCommentBusy] = useState(false);

  // Pathologist correction state
  const [edits, setEdits] = useState({});
  const [resolutionNote, setResolutionNote] = useState("");
  const [rejectNote, setRejectNote] = useState("");
  const [corrBusy, setCorrBusy] = useState(false);

  // Doctor correction request state
  const [reqReason, setReqReason] = useState("");

  const isPathologist = userRole === ROLES.PATHOLOGIST;
  const isDoctor = userRole === ROLES.DOCTOR;

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [rep, revs] = await Promise.all([
        api(`/laboratory/reports/${reportId}`),
        isPathologist ? api(`/laboratory/reports/${reportId}/revisions`).catch(() => []) : Promise.resolve([]),
      ]);
      setReport(rep);
      setRevisions(Array.isArray(revs) ? revs : []);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [reportId, isPathologist]);

  useEffect(() => {
    load();
  }, [load]);

  function toggleEditResult(r) {
    setEdits((prev) => {
      const next = { ...prev };
      if (next[r.id]) {
        delete next[r.id];
      } else {
        next[r.id] = {
          result_id: r.id,
          result_value: r.result_value,
          unit: r.unit || "",
          reference_range: r.reference_range || "",
          abnormal_flag: r.abnormal_flag === true ? "true" : r.abnormal_flag === false ? "false" : "",
          notes: r.notes || "",
        };
      }
      return next;
    });
  }

  async function addComment(event) {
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
      toast.success("Comment added.");
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setCommentBusy(false);
    }
  }

  async function submitCompleteCorrection(event) {
    event.preventDefault();
    const list = Object.values(edits);
    if (list.length === 0) return setError("Select at least one result row to correct.");
    for (const c of list) {
      if (!c.result_value.trim()) return setError("Corrected result value cannot be blank.");
    }
    setCorrBusy(true);
    setError("");
    try {
      await api(`/laboratory/corrections/${correction.correction_id}/complete`, {
        method: "POST",
        body: {
          corrections: list.map((c) => ({
            result_id: c.result_id,
            result_value: c.result_value.trim(),
            unit: c.unit.trim() || null,
            reference_range: c.reference_range.trim() || null,
            abnormal_flag: c.abnormal_flag === "true" ? true : c.abnormal_flag === "false" ? false : null,
            notes: c.notes.trim() || null,
          })),
          resolution_note: resolutionNote.trim() || null,
        },
      });
      toast.success("Correction completed and report updated.");
      await onChanged?.();
      onClose();
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setCorrBusy(false);
    }
  }

  async function submitRejectCorrection(event) {
    event.preventDefault();
    if (rejectNote.trim().length < 3) return setError("Provide a rejection note (at least 3 characters).");
    setCorrBusy(true);
    setError("");
    try {
      await api(`/laboratory/corrections/${correction.correction_id}/reject`, {
        method: "POST",
        body: { resolution_note: rejectNote.trim() },
      });
      toast.info("Correction request rejected.");
      await onChanged?.();
      onClose();
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setCorrBusy(false);
    }
  }

  async function submitDoctorCorrectionRequest(event) {
    event.preventDefault();
    if (reqReason.trim().length < 3) return setError("Describe what needs correcting (at least 3 characters).");
    setCorrBusy(true);
    setError("");
    try {
      await api(`/laboratory/reports/${reportId}/corrections`, {
        method: "POST",
        body: { reason: reqReason.trim() },
      });
      setReqReason("");
      toast.success("Correction request submitted.");
      await load();
      await onChanged?.();
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setCorrBusy(false);
    }
  }

  return (
    <Modal
      title={report ? `Report ${report.report_code}` : "Laboratory Report"}
      subtitle={report ? `${report.patient_name} (${report.patient_id}) · Visit ${report.visit_id}` : ""}
      size="xl"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={() => window.print()}>
            <i className="bi bi-printer" /> Print Report
          </button>
          <button type="button" className="btn btn-primary" onClick={onClose}>Close</button>
        </>
      }
    >
      <Alert>{error}</Alert>
      {loading ? (
        <LoadingBlock text="Loading report..." />
      ) : report && (
        <>
          <dl className="detail-list">
            <div><dt>Report Code</dt><dd>{report.report_code}</dd></div>
            <div><dt>Status</dt><dd><StatusBadge value={report.status} /></dd></div>
            <div><dt>Finalized At</dt><dd>{formatDateTime(report.finalized_at)}</dd></div>
            <div><dt>Last Corrected</dt><dd>{formatDateTime(report.last_corrected_at)}</dd></div>
          </dl>

          {correction && (
            <Alert type="warning">
              Correction Request #{correction.correction_id} ({correction.status}): &ldquo;{correction.reason}&rdquo;
            </Alert>
          )}

          {report.items.map((item) => (
            <div key={item.item_id} className="subcard">
              <div className="card-head" style={{ marginBottom: 8 }}>
                <div>
                  <strong>{item.test_code} — {item.test_name}</strong>
                  <span className="cell-sub">Sample: {item.sample_code || "—"}</span>
                </div>
                <StatusBadge value={item.status} />
              </div>

              <div className="table-wrap">
                <table className="table-compact">
                  <thead>
                    <tr>
                      <th>Analyte</th>
                      <th>Result</th>
                      <th>Unit</th>
                      <th>Reference Range</th>
                      <th>Flag</th>
                      {isPathologist && correction?.status === "Requested" && <th className="no-print">Correct</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {(item.results || []).map((r) => {
                      const edit = edits[r.id];
                      return (
                        <tr key={r.id}>
                          <td className="cell-strong">{r.analyte_name} <span className="cell-sub">{r.analyte_code}</span></td>
                          <td>
                            {edit ? (
                              <input
                                className="input"
                                value={edit.result_value}
                                onChange={(e) => setEdits((p) => ({ ...p, [r.id]: { ...p[r.id], result_value: e.target.value } }))}
                              />
                            ) : (
                              <strong>{r.result_value}</strong>
                            )}
                          </td>
                          <td>{edit ? <input className="input" value={edit.unit} onChange={(e) => setEdits((p) => ({ ...p, [r.id]: { ...p[r.id], unit: e.target.value } }))} /> : (r.unit || "—")}</td>
                          <td>{edit ? <input className="input" value={edit.reference_range} onChange={(e) => setEdits((p) => ({ ...p, [r.id]: { ...p[r.id], reference_range: e.target.value } }))} /> : (r.reference_range || "—")}</td>
                          <td>
                            {edit ? (
                              <select className="select" value={edit.abnormal_flag} onChange={(e) => setEdits((p) => ({ ...p, [r.id]: { ...p[r.id], abnormal_flag: e.target.value } }))}>
                                <option value="">Unspecified</option>
                                <option value="false">Normal</option>
                                <option value="true">Abnormal</option>
                              </select>
                            ) : (
                              r.abnormal_flag === true ? <StatusBadge value="Abnormal" tone="danger" /> : r.abnormal_flag === false ? <StatusBadge value="Normal" tone="success" /> : "—"
                            )}
                          </td>
                          {isPathologist && correction?.status === "Requested" && (
                            <td className="no-print">
                              <button type="button" className="btn btn-light btn-sm" onClick={() => toggleEditResult(r)}>
                                {edit ? "Undo" : "Edit"}
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          ))}

          {isPathologist && correction?.status === "Requested" && (
            <div className="grid-2 no-print">
              <form className="subcard" onSubmit={submitCompleteCorrection}>
                <h3 className="section-title" style={{ marginBottom: 8 }}>Complete Correction</h3>
                <Field label="Resolution note (optional)" htmlFor="corr-res-note">
                  <input id="corr-res-note" className="input" value={resolutionNote} onChange={(e) => setResolutionNote(e.target.value)} />
                </Field>
                <button type="submit" className="btn btn-primary btn-sm" disabled={corrBusy || Object.keys(edits).length === 0}>
                  {corrBusy && <Spinner small />} Save &amp; Complete Correction
                </button>
              </form>

              <form className="subcard" onSubmit={submitRejectCorrection}>
                <h3 className="section-title" style={{ marginBottom: 8 }}>Reject Correction</h3>
                <Field label="Rejection reason" htmlFor="corr-rej-note" required>
                  <input id="corr-rej-note" className="input" value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} />
                </Field>
                <button type="submit" className="btn btn-danger btn-sm" disabled={corrBusy}>
                  {corrBusy && <Spinner small />} Reject Request
                </button>
              </form>
            </div>
          )}

          {isPathologist && revisions.length > 0 && (
            <div className="subcard">
              <h3 className="section-title" style={{ marginBottom: 8 }}>Result Revision History</h3>
              <div className="timeline">
                {revisions.map((rev) => (
                  <div key={rev.id} className="timeline-item">
                    <div>
                      <strong>Result #{rev.result_id} (Correction #{rev.correction_id})</strong>
                      <span className="cell-sub">{rev.previous_value} &rarr; {rev.new_value}</span>
                    </div>
                    <span className="cell-sub">{formatDateTime(rev.changed_at)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="subcard no-print">
            <h3 className="section-title" style={{ marginBottom: 8 }}>Report Comments ({report.comments.length})</h3>
            {report.comments.length > 0 && (
              <div className="timeline" style={{ marginBottom: 10 }}>
                {report.comments.map((c) => (
                  <div key={c.id} className="timeline-item">
                    <div>
                      <strong>{c.author_role} #{c.author_user_id}</strong>
                      <p>{c.comment}</p>
                    </div>
                    <span className="cell-sub">{formatDateTime(c.created_at)}</span>
                  </div>
                ))}
              </div>
            )}
            <form onSubmit={addComment} style={{ display: "flex", gap: 8 }}>
              <input className="input" placeholder="Add report comment..." value={comment} onChange={(e) => setComment(e.target.value)} />
              <button type="submit" className="btn btn-light" disabled={commentBusy || !comment.trim()}>Add</button>
            </form>
          </div>

          {isDoctor && report.status === "Finalized" && !report.open_correction && (
            <form className="subcard no-print" onSubmit={submitDoctorCorrectionRequest}>
              <h3 className="section-title" style={{ marginBottom: 6 }}>Request Correction</h3>
              <div style={{ display: "flex", gap: 8 }}>
                <input className="input" placeholder="Describe discrepancy for Pathologist..." value={reqReason} onChange={(e) => setReqReason(e.target.value)} />
                <button type="submit" className="btn btn-danger btn-sm" disabled={corrBusy}>Request Correction</button>
              </div>
            </form>
          )}
        </>
      )}
    </Modal>
  );
}

export default function LaboratoryPage() {
  const { user } = useAuth();
  const toast = useToast();

  const isLabAssistant = user.role === ROLES.LAB_ASSISTANT;
  const isPathologist = user.role === ROLES.PATHOLOGIST;
  const isDoctor = user.role === ROLES.DOCTOR;
  const isAdmin = user.role === ROLES.ADMIN;

  const defaultTab = isLabAssistant
    ? "queue"
    : isPathologist
      ? "verification"
      : isDoctor
        ? "doctor-reports"
        : "catalog";

  const [tab, setTab] = useState(defaultTab);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Shared / role datasets
  const [queueItems, setQueueItems] = useState([]);
  const [queueStatusFilter, setQueueStatusFilter] = useState("");
  const [selectedItemIds, setSelectedItemIds] = useState([]);
  const [verificationOrders, setVerificationOrders] = useState([]);
  const [corrections, setCorrections] = useState([]);
  const [corrFilter, setCorrFilter] = useState("");
  const [tests, setTests] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [labVisits, setLabVisits] = useState([]);

  // Doctor visit lookup
  const [doctorVisits, setDoctorVisits] = useState([]);
  const [selectedDocVisitId, setSelectedDocVisitId] = useState("");
  const [docOrders, setDocOrders] = useState([]);
  const [docReports, setDocReports] = useState([]);

  // Modals
  const [collectModalOpen, setCollectModalOpen] = useState(false);
  const [resultItem, setResultItem] = useState(null);
  const [verifyOrderId, setVerifyOrderId] = useState(null);
  const [reportModal, setReportModal] = useState(null); // { reportId, correction }
  const [testModal, setTestModal] = useState({ open: false, test: null });
  const [returnVisit, setReturnVisit] = useState(null);
  const [returnBusy, setReturnBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setError("");
    setLoading(true);
    try {
      if (isLabAssistant) {
        const qs = buildQuery({ status: queueStatusFilter });
        const [q, t, v] = await Promise.all([
          api(`/laboratory/orders${qs}`),
          api("/laboratory/tests?include_inactive=true"),
          api("/patients/visits/queue"),
        ]);
        setQueueItems(Array.isArray(q) ? q : []);
        setTests(Array.isArray(t) ? t : []);
        setLabVisits(Array.isArray(v) ? v : []);
      } else if (isPathologist) {
        const qQs = buildQuery({ status: queueStatusFilter });
        const cQs = buildQuery({ status: corrFilter });
        const [vq, q, c, v] = await Promise.all([
          api("/laboratory/verification-queue"),
          api(`/laboratory/orders${qQs}`),
          api(`/laboratory/corrections${cQs}`),
          api("/patients/visits/queue"),
        ]);
        setVerificationOrders(Array.isArray(vq) ? vq : []);
        setQueueItems(Array.isArray(q) ? q : []);
        setCorrections(Array.isArray(c) ? c : []);
        setLabVisits(Array.isArray(v) ? v : []);
      } else if (isDoctor) {
        const cQs = buildQuery({ status: corrFilter });
        const [vis, c] = await Promise.all([
          fetchAll("/visits"),
          api(`/laboratory/corrections${cQs}`),
        ]);
        setDoctorVisits(vis);
        setCorrections(Array.isArray(c) ? c : []);
        if (!selectedDocVisitId && vis.length > 0) {
          setSelectedDocVisitId(vis[0].visit_id);
        }
      } else if (isAdmin) {
        const [t, d] = await Promise.all([
          api("/laboratory/tests?include_inactive=true"),
          fetchAll("/departments"),
        ]);
        setTests(Array.isArray(t) ? t : []);
        setDepartments(Array.isArray(d) ? d : []);
      }
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [isLabAssistant, isPathologist, isDoctor, isAdmin, queueStatusFilter, corrFilter, selectedDocVisitId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!isDoctor || !selectedDocVisitId) return;
    Promise.all([
      api(`/laboratory/visits/${encodeURIComponent(selectedDocVisitId)}/orders`).catch(() => []),
      api(`/laboratory/visits/${encodeURIComponent(selectedDocVisitId)}/reports`).catch(() => []),
    ]).then(([o, r]) => {
      setDocOrders(Array.isArray(o) ? o : []);
      setDocReports(Array.isArray(r) ? r : []);
    });
  }, [isDoctor, selectedDocVisitId]);

  const selectedQueueObjects = useMemo(
    () => queueItems.filter((item) => selectedItemIds.includes(item.item_id)),
    [queueItems, selectedItemIds],
  );

  function toggleSelectItem(itemId) {
    setSelectedItemIds((prev) => (prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId]));
  }

  async function confirmReturnToDoctor() {
    if (!returnVisit) return;
    setReturnBusy(true);
    try {
      await api(`/patients/visits/${encodeURIComponent(returnVisit.visit_id)}/status`, {
        method: "PATCH",
        body: { status: "With Doctor", reason: "Laboratory work completed" },
      });
      toast.success(`Visit ${returnVisit.visit_id} returned to With Doctor.`);
      setReturnVisit(null);
      await loadAll();
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setReturnBusy(false);
    }
  }

  const tabs = useMemo(() => {
    if (isLabAssistant) {
      return [
        { key: "queue", label: "Work Queue", icon: "bi-eyedropper", badge: queueItems.length },
        { key: "visits", label: "Lab Visits Queue", icon: "bi-clipboard2-pulse", badge: labVisits.length },
        { key: "catalog", label: "Department Test Catalog", icon: "bi-journal-text", badge: tests.length },
      ];
    }
    if (isPathologist) {
      return [
        { key: "verification", label: "Verification Queue", icon: "bi-clipboard-check", badge: verificationOrders.length },
        { key: "corrections", label: "Correction Requests", icon: "bi-exclamation-circle", badge: corrections.length },
        { key: "queue", label: "Pending Lab Items", icon: "bi-list-check", badge: queueItems.length },
        { key: "visits", label: "Lab Visits Queue", icon: "bi-clipboard2-pulse", badge: labVisits.length },
      ];
    }
    if (isDoctor) {
      return [
        { key: "doctor-reports", label: "Orders & Reports by Visit", icon: "bi-file-earmark-medical" },
        { key: "corrections", label: "My Correction Requests", icon: "bi-exclamation-circle", badge: corrections.length },
      ];
    }
    return [{ key: "catalog", label: "Lab Test Catalog", icon: "bi-journal-text", badge: tests.length }];
  }, [isLabAssistant, isPathologist, isDoctor, queueItems.length, labVisits.length, tests.length, verificationOrders.length, corrections.length]);

  return (
    <AppShell
      title="Laboratory"
      subtitle={
        isLabAssistant
          ? "Department specimen collection, result entry, and test catalog"
          : isPathologist
            ? "Result verification, report finalization, and corrections"
            : isDoctor
              ? "Review laboratory orders, finalized reports, and correction requests"
              : "Manage hospital laboratory test catalog"
      }
      actions={
        <>
          <button type="button" className="btn btn-light" onClick={loadAll} disabled={loading}>
            <i className="bi bi-arrow-clockwise" /> Refresh
          </button>
          {(isAdmin || isLabAssistant) && tab === "catalog" && (
            <button type="button" className="btn btn-primary" onClick={() => setTestModal({ open: true, test: null })}>
              <i className="bi bi-plus-lg" /> Add Lab Test
            </button>
          )}
        </>
      }
    >
      <Alert>{error}</Alert>

      <div className="grid grid-stats">
        {isLabAssistant && (
          <>
            <StatCard icon="bi-eyedropper" label="Queue Items" value={queueItems.length} />
            <StatCard icon="bi-clipboard2-pulse" label="Lab Stage Visits" value={labVisits.length} />
            <StatCard icon="bi-journal-text" label="Department Tests" value={tests.length} />
          </>
        )}
        {isPathologist && (
          <>
            <StatCard icon="bi-clipboard-check" label="Orders to Verify" value={verificationOrders.length} />
            <StatCard icon="bi-exclamation-circle" label="Correction Requests" value={corrections.length} tone={corrections.some((c) => c.status === "Requested") ? "warning" : undefined} />
            <StatCard icon="bi-list-check" label="Pending Lab Items" value={queueItems.length} />
          </>
        )}
        {isDoctor && (
          <>
            <StatCard icon="bi-file-earmark-medical" label="Visit Orders" value={docOrders.length} />
            <StatCard icon="bi-patch-check" label="Finalized Reports" value={docReports.length} tone="success" />
            <StatCard icon="bi-exclamation-circle" label="My Correction Requests" value={corrections.length} />
          </>
        )}
        {isAdmin && (
          <>
            <StatCard icon="bi-journal-text" label="Total Lab Tests" value={tests.length} />
            <StatCard icon="bi-check-circle" label="Active Tests" value={tests.filter((t) => t.is_active).length} tone="success" />
          </>
        )}
      </div>

      <Tabs active={tab} onChange={setTab} tabs={tabs} />

      {loading ? (
        <LoadingBlock text="Loading laboratory workspace..." />
      ) : (
        <>
          {/* LAB ASSISTANT & PATHOLOGIST: WORK QUEUE */}
          {tab === "queue" && (isLabAssistant || isPathologist) && (
            <section className="card">
              <div className="toolbar">
                <select
                  className="select"
                  aria-label="Filter queue status"
                  value={queueStatusFilter}
                  onChange={(e) => setQueueStatusFilter(e.target.value)}
                >
                  <option value="">All active statuses</option>
                  {isLabAssistant ? (
                    <>
                      <option value="Ordered">Ordered</option>
                      <option value="Specimen Collected">Specimen Collected</option>
                      <option value="Reverification Requested">Reverification Requested</option>
                    </>
                  ) : (
                    <>
                      <option value="Pending Verification">Pending Verification</option>
                      <option value="Reverification Requested">Reverification Requested</option>
                    </>
                  )}
                </select>
                {isLabAssistant && selectedQueueObjects.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setCollectModalOpen(true)}
                  >
                    <i className="bi bi-eyedropper" /> Collect Sample ({selectedQueueObjects.length})
                  </button>
                )}
              </div>

              {queueItems.length === 0 ? (
                <EmptyState icon="bi-eyedropper" title="No laboratory items waiting">
                  Items matching the selected status will appear here.
                </EmptyState>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        {isLabAssistant && <th>Select</th>}
                        <th>Order / Visit</th>
                        <th>Patient</th>
                        <th>Test</th>
                        <th>Specimen</th>
                        <th>Sample</th>
                        <th>Status</th>
                        <th>Ordered</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {queueItems.map((item) => {
                        const canSelectForSample = isLabAssistant && item.status === "Ordered";
                        const canEnterResults =
                          isLabAssistant &&
                          ["Specimen Collected", "Reverification Requested"].includes(item.status);
                        return (
                          <tr key={item.item_id}>
                            {isLabAssistant && (
                              <td>
                                {canSelectForSample ? (
                                  <input
                                    type="checkbox"
                                    aria-label={`Select ${item.test_code}`}
                                    checked={selectedItemIds.includes(item.item_id)}
                                    onChange={() => toggleSelectItem(item.item_id)}
                                  />
                                ) : "—"}
                              </td>
                            )}
                            <td>
                              <span className="cell-strong">{item.order_code}</span>
                              <span className="cell-sub">{item.visit_id}</span>
                            </td>
                            <td>
                              <span className="cell-strong">{item.patient_name}</span>
                              <span className="cell-sub">{item.patient_id}</span>
                            </td>
                            <td>
                              <span className="cell-strong">{item.test_code}</span>
                              <span className="cell-sub">{item.test_name}</span>
                            </td>
                            <td>{item.specimen_type}</td>
                            <td>{item.sample_code || "—"}</td>
                            <td><StatusBadge value={item.status} /></td>
                            <td>{formatDateTime(item.ordered_at)}</td>
                            <td>
                              {canEnterResults ? (
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  onClick={() => setResultItem(item)}
                                >
                                  {item.status === "Reverification Requested" ? "Re-enter Results" : "Enter Results"}
                                </button>
                              ) : isPathologist ? (
                                <button
                                  type="button"
                                  className="btn btn-light btn-sm"
                                  onClick={() => setVerifyOrderId(item.order_id)}
                                >
                                  Inspect Order
                                </button>
                              ) : (
                                <span className="cell-sub">Check box to collect</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* PATHOLOGIST: VERIFICATION QUEUE */}
          {tab === "verification" && isPathologist && (
            <section className="card">
              <div className="card-head">
                <div>
                  <h2>Orders Pending Verification</h2>
                  <p>Review analyte values, request re-verification if needed, or finalize complete orders into official reports.</p>
                </div>
              </div>
              {verificationOrders.length === 0 ? (
                <EmptyState icon="bi-clipboard-check" title="No orders waiting for verification">
                  Orders with submitted results will appear here.
                </EmptyState>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Order #</th>
                        <th>Visit</th>
                        <th>Patient</th>
                        <th>Progress</th>
                        <th>Ready</th>
                        <th>Created</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {verificationOrders.map((o) => (
                        <tr key={o.order_id}>
                          <td className="cell-strong">{o.order_code}</td>
                          <td>{o.visit_id}</td>
                          <td>
                            <span className="cell-strong">{o.patient_name}</span>
                            <span className="cell-sub">{o.patient_id}</span>
                          </td>
                          <td>{o.items_pending_verification} / {o.items_total} pending verification</td>
                          <td>
                            <StatusBadge
                              value={o.ready_to_finalize ? "Ready to Finalize" : `${o.items_outstanding} Pending Lab`}
                              tone={o.ready_to_finalize ? "success" : "warning"}
                            />
                          </td>
                          <td>{formatDateTime(o.created_at)}</td>
                          <td>
                            <button type="button" className="btn btn-primary btn-sm" onClick={() => setVerifyOrderId(o.order_id)}>
                              Review Order
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* PATHOLOGIST & DOCTOR: CORRECTION REQUESTS */}
          {tab === "corrections" && (isPathologist || isDoctor) && (
            <section className="card">
              <div className="toolbar">
                <select
                  className="select"
                  aria-label="Filter correction status"
                  value={corrFilter}
                  onChange={(e) => setCorrFilter(e.target.value)}
                >
                  <option value="">{isPathologist ? "Default (Requested)" : "All statuses"}</option>
                  <option value="Requested">Requested</option>
                  <option value="Completed">Completed</option>
                  <option value="Rejected">Rejected</option>
                </select>
              </div>
              {corrections.length === 0 ? (
                <EmptyState icon="bi-check2-square" title="No correction requests">
                  There are no report correction requests matching this filter.
                </EmptyState>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Report #</th>
                        <th>Order #</th>
                        <th>Reason</th>
                        <th>Status</th>
                        <th>Requested</th>
                        <th>Resolution</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {corrections.map((c) => (
                        <tr key={c.correction_id}>
                          <td className="cell-strong">{c.report_code}</td>
                          <td>{c.order_code}</td>
                          <td>{c.reason}</td>
                          <td><StatusBadge value={c.status} /></td>
                          <td>{formatDateTime(c.requested_at)}</td>
                          <td>{c.resolution_note || "—"}</td>
                          <td>
                            <button
                              type="button"
                              className="btn btn-light btn-sm"
                              onClick={() => setReportModal({ reportId: c.report_id, correction: c })}
                            >
                              {isPathologist && c.status === "Requested" ? "Handle Correction" : "Open Report"}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* DOCTOR: ORDERS & REPORTS BY VISIT */}
          {tab === "doctor-reports" && isDoctor && (
            <section className="card">
              <div className="toolbar">
                <select
                  className="select"
                  style={{ flex: "1 1 300px" }}
                  aria-label="Select visit"
                  value={selectedDocVisitId}
                  onChange={(e) => setSelectedDocVisitId(e.target.value)}
                >
                  <option value="">Select a visit...</option>
                  {doctorVisits.map((v) => (
                    <option key={v.visit_id} value={v.visit_id}>
                      {v.visit_id} — {v.patient_name} ({v.status})
                    </option>
                  ))}
                </select>
              </div>

              {!selectedDocVisitId ? (
                <EmptyState icon="bi-file-earmark-medical" title="Select a visit">
                  Choose one of your visits to inspect its laboratory orders and finalized reports.
                </EmptyState>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
                  <div>
                    <h3 className="section-title" style={{ marginBottom: 8 }}>Finalized Reports ({docReports.length})</h3>
                    {docReports.length === 0 ? (
                      <p className="cell-sub">No finalized laboratory reports for this visit yet.</p>
                    ) : (
                      <div className="table-wrap">
                        <table className="table-compact">
                          <thead><tr><th>Report #</th><th>Order #</th><th>Tests</th><th>Status</th><th>Finalized</th><th>Action</th></tr></thead>
                          <tbody>
                            {docReports.map((r) => (
                              <tr key={r.report_id}>
                                <td className="cell-strong">{r.report_code}</td>
                                <td>{r.order_code}</td>
                                <td>{r.test_count}</td>
                                <td><StatusBadge value={r.status} /></td>
                                <td>{formatDateTime(r.finalized_at)}</td>
                                <td>
                                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setReportModal({ reportId: r.report_id, correction: null })}>
                                    View Report
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>

                  <div>
                    <h3 className="section-title" style={{ marginBottom: 8 }}>Orders ({docOrders.length})</h3>
                    {docOrders.length === 0 ? (
                      <p className="cell-sub">No laboratory orders for this visit.</p>
                    ) : (
                      docOrders.map((o) => (
                        <div key={o.order_id} className="subcard" style={{ marginBottom: 10 }}>
                          <div className="card-head" style={{ marginBottom: 8 }}>
                            <strong>{o.order_code} · {formatDateTime(o.created_at)}</strong>
                            {o.report_id && (
                              <button type="button" className="btn btn-light btn-sm" onClick={() => setReportModal({ reportId: o.report_id, correction: null })}>
                                Open {o.report_code}
                              </button>
                            )}
                          </div>
                          <div className="table-wrap">
                            <table className="table-compact">
                              <thead><tr><th>Code</th><th>Test</th><th>Status</th><th>Sample</th></tr></thead>
                              <tbody>
                                {o.items.map((item) => (
                                  <tr key={item.item_id}>
                                    <td className="cell-strong">{item.test_code}</td>
                                    <td>{item.test_name}</td>
                                    <td><StatusBadge value={item.status} /></td>
                                    <td>{item.sample_code || "—"}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </section>
          )}

          {/* LAB ASSISTANT & PATHOLOGIST: VISITS IN LAB STAGE */}
          {tab === "visits" && (isLabAssistant || isPathologist) && (
            <section className="card">
              <div className="card-head">
                <div>
                  <h2>Visits in Lab Tests Stage</h2>
                  <p>Return visits to With Doctor once laboratory processing is complete.</p>
                </div>
              </div>
              {labVisits.length === 0 ? (
                <EmptyState icon="bi-clipboard2-pulse" title="No visits waiting in Lab Tests">
                  Visits sent to Lab Tests by a doctor will appear here.
                </EmptyState>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Visit ID</th><th>Patient</th><th>Priority</th><th>Status</th><th>Created</th><th>Action</th></tr></thead>
                    <tbody>
                      {labVisits.map((v) => (
                        <tr key={v.visit_id}>
                          <td className="cell-strong">{v.visit_id}</td>
                          <td><span className="cell-strong">{v.patient_name}</span><span className="cell-sub">{v.patient_business_id}</span></td>
                          <td><StatusBadge value={v.priority} /></td>
                          <td><StatusBadge value={v.status} /></td>
                          <td>{formatDateTime(v.created_at)}</td>
                          <td>
                            <button type="button" className="btn btn-light btn-sm" onClick={() => setReturnVisit(v)}>
                              <i className="bi bi-arrow-left-right" /> Return to Doctor
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {/* LAB ASSISTANT & ADMIN: TEST CATALOG */}
          {tab === "catalog" && (isLabAssistant || isAdmin) && (
            <section className="card">
              {tests.length === 0 ? (
                <EmptyState icon="bi-journal-text" title="No tests in catalog">
                  Add laboratory tests so doctors can order them.
                </EmptyState>
              ) : (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Code</th>
                        <th>Test Name</th>
                        <th>Category</th>
                        <th>Specimen</th>
                        <th>Dept ID</th>
                        <th>Fee</th>
                        <th>TAT</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {tests.map((t) => (
                        <tr key={t.id}>
                          <td className="cell-strong">{t.code}</td>
                          <td>{t.name}</td>
                          <td>{t.category || "—"}</td>
                          <td>{t.specimen_type}</td>
                          <td>{t.department_id ? `#${t.department_id}` : "—"}</td>
                          <td>{formatCurrency(t.fee)}</td>
                          <td>{t.estimated_tat_minutes ? `${t.estimated_tat_minutes} min` : "—"}</td>
                          <td><StatusBadge value={t.is_active ? "Active" : "Inactive"} /></td>
                          <td>
                            <IconButton icon="bi-pencil" title="Edit test" onClick={() => setTestModal({ open: true, test: t })} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </>
      )}

      {collectModalOpen && (
        <CollectSampleModal
          selectedItems={selectedQueueObjects}
          onClose={() => setCollectModalOpen(false)}
          onSaved={async (msg) => {
            setCollectModalOpen(false);
            setSelectedItemIds([]);
            toast.success(msg);
            await loadAll();
          }}
        />
      )}

      {resultItem && (
        <ResultEntryModal
          queueItem={resultItem}
          onClose={() => setResultItem(null)}
          onSaved={async (msg) => {
            setResultItem(null);
            toast.success(msg);
            await loadAll();
          }}
        />
      )}

      {verifyOrderId && (
        <VerifyOrderModal
          orderId={verifyOrderId}
          onClose={() => setVerifyOrderId(null)}
          onChanged={async (finalizedReportId) => {
            if (finalizedReportId) {
              setVerifyOrderId(null);
              setReportModal({ reportId: finalizedReportId, correction: null });
            }
            await loadAll();
          }}
        />
      )}

      {reportModal && (
        <ReportAndCorrectionModal
          reportId={reportModal.reportId}
          correction={reportModal.correction}
          userRole={user.role}
          onClose={() => setReportModal(null)}
          onChanged={loadAll}
        />
      )}

      {testModal.open && (
        <LabTestFormModal
          test={testModal.test}
          departments={departments}
          user={user}
          onClose={() => setTestModal({ open: false, test: null })}
          onSaved={async (msg) => {
            setTestModal({ open: false, test: null });
            toast.success(msg);
            await loadAll();
          }}
        />
      )}

      {returnVisit && (
        <ConfirmDialog
          title="Return Visit to Doctor?"
          message={`Move visit ${returnVisit.visit_id} (${returnVisit.patient_name}) from Lab Tests back to With Doctor?`}
          confirmLabel="Return to Doctor"
          busy={returnBusy}
          onConfirm={confirmReturnToDoctor}
          onCancel={() => setReturnVisit(null)}
        />
      )}
    </AppShell>
  );
}
