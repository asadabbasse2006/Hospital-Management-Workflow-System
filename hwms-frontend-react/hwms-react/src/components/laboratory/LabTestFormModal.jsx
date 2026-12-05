import { useState } from "react";
import { api } from "../../api/client";
import { ROLES } from "../../config";
import { Alert, Field, Modal, Spinner } from "../ui";

export default function LabTestFormModal({ test, departments, user, onClose, onSaved }) {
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
