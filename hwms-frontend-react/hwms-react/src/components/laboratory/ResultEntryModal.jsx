import { useEffect, useState } from "react";
import { api } from "../../api/client";
import { Alert, Field, IconButton, LoadingBlock, Modal, Spinner } from "../ui";

export default function ResultEntryModal({ queueItem, onClose, onSaved }) {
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
