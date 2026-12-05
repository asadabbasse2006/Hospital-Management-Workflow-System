import { useCallback, useEffect, useMemo, useState } from "react";
import { api, fetchAll } from "../api/client";
import { getReference, invalidateReference } from "../lib/referenceCache";
import AppShell from "../components/AppShell";
import { useToast } from "../components/Toast";
import { Alert, ConfirmDialog, EmptyState, Field, IconButton, LoadingBlock, Modal, Spinner, StatCard, StatusBadge } from "../components/ui";

function DepartmentForm({ department, onClose, onSaved }) {
  const editing = Boolean(department);
  const [name, setName] = useState(department?.name || "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    const trimmed = name.trim();
    if (trimmed.length < 2) return setError("Department name must contain at least 2 characters.");
    setBusy(true);
    try {
      await api(editing ? `/departments/${department.id}` : "/departments", { method: editing ? "PATCH" : "POST", body: { name: trimmed } });
      invalidateReference("/departments");
      await onSaved(editing ? "Department updated successfully." : "Department created successfully.");
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal title={editing ? "Edit department" : "Add department"} onClose={onClose} busy={busy} size="sm"
      footer={<>
        <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="submit" form="dept-form" className="btn btn-primary" disabled={busy}>{busy && <Spinner small />} Save</button>
      </>}>
      <Alert>{error}</Alert>
      <form id="dept-form" onSubmit={submit} noValidate>
        <Field label="Department name" htmlFor="d-name">
          <input id="d-name" className="input" maxLength={150} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}

export default function DepartmentsPage() {
  const toast = useToast();
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [form, setForm] = useState({ open: false, department: null });
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirmError, setConfirmError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try { setDepartments(await getReference("/departments")); }
    catch (e) { if (!e.redirecting) setError(e.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return departments.filter((d) => !q || d.name.toLowerCase().includes(q));
  }, [departments, query]);
  const active = departments.filter((d) => d.is_active).length;

  async function toggleStatus() {
    setBusy(true); setConfirmError("");
    try {
      await api(`/departments/${confirm.id}/status`, { method: "PATCH", body: { is_active: !confirm.is_active } });
      invalidateReference("/departments");
      toast.success(`Department ${confirm.is_active ? "deactivated" : "activated"} successfully.`);
      setConfirm(null);
      await load();
    } catch (e) {
      if (!e.redirecting) setConfirmError(e.message);
    } finally { setBusy(false); }
  }

  return (
    <AppShell title="Departments" subtitle="Manage hospital departments"
      actions={<button type="button" className="btn btn-primary" onClick={() => setForm({ open: true, department: null })}><i className="bi bi-plus-lg" /> Add department</button>}>
      <Alert>{error}</Alert>
      <div className="grid grid-stats">
        <StatCard icon="bi-diagram-3" label="Total departments" value={departments.length} />
        <StatCard icon="bi-check-circle" label="Active" value={active} />
        <StatCard icon="bi-slash-circle" label="Inactive" value={departments.length - active} />
      </div>
      <section className="card">
        <div className="toolbar">
          <div className="input-icon"><i className="bi bi-search" aria-hidden="true" /><input className="input" placeholder="Search departments" aria-label="Search departments" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
          <IconButton icon="bi-arrow-clockwise" title="Refresh" onClick={load} />
        </div>
        {loading ? <LoadingBlock text="Loading departments..." /> : rows.length === 0 ? (
          <EmptyState icon="bi-diagram-3" title="No departments found">Add a department or change the search.</EmptyState>
        ) : (
          <div className="table-wrap" role="region" aria-label="Departments" tabIndex={0}>
            <table aria-label="Departments">
              <thead><tr><th scope="col">ID</th><th scope="col">Name</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={d.id}>
                    <td>#{d.id}</td>
                    <th scope="row" className="cell-strong">{d.name}</th>
                    <td><StatusBadge value={d.is_active ? "Active" : "Inactive"} /></td>
                    <td><div className="row-actions">
                      <IconButton icon="bi-pencil" title="Edit department" onClick={() => setForm({ open: true, department: d })} />
                      <IconButton icon={d.is_active ? "bi-toggle-on" : "bi-toggle-off"} tone={d.is_active ? "danger" : undefined} title={d.is_active ? "Deactivate department" : "Activate department"} onClick={() => setConfirm(d)} />
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {form.open && <DepartmentForm department={form.department} onClose={() => setForm({ open: false, department: null })}
        onSaved={async (m) => { setForm({ open: false, department: null }); await load(); toast.success(m); }} />}
      {confirm && <ConfirmDialog title={`${confirm.is_active ? "Deactivate" : "Activate"} department?`}
        message={`Are you sure you want to ${confirm.is_active ? "deactivate" : "activate"} "${confirm.name}"?`}
        confirmLabel={confirm.is_active ? "Deactivate" : "Activate"} danger={confirm.is_active} busy={busy} error={confirmError}
        onConfirm={toggleStatus} onCancel={() => { setConfirm(null); setConfirmError(""); }} />}
    </AppShell>
  );
}
