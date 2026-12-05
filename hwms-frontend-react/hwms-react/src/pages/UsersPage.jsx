import { useCallback, useEffect, useMemo, useState } from "react";
import { api, fetchAll } from "../api/client";
import AppShell from "../components/AppShell";
import { useToast } from "../components/Toast";
import { Alert, ConfirmDialog, EmptyState, Field, IconButton, LoadingBlock, Modal, Pagination, Spinner, StatCard, StatusBadge } from "../components/ui";
import { formatDate, initials } from "../lib/format";

const PAGE_SIZE = 10;

function UserForm({ user, roles, departments, onClose, onSaved }) {
  const editing = Boolean(user);
  const [form, setForm] = useState({
    full_name: user?.full_name || "", username: user?.username || "", password: "",
    role_id: user ? String(user.role_id) : "", department_id: user?.department_id ? String(user.department_id) : "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (key) => (event) => setForm((f) => ({ ...f, [key]: event.target.value }));

  // Active departments, plus the user's current one if it has since been deactivated.
  const options = departments.filter((d) => d.is_active || d.id === user?.department_id);

  async function submit(event) {
    event.preventDefault();
    setError("");
    const fullName = form.full_name.trim();
    const username = form.username.trim().toLowerCase();
    const roleId = Number(form.role_id);

    if (fullName.length < 2) return setError("Full name must contain at least 2 characters.");
    if (username.length < 3) return setError("Username must contain at least 3 characters.");
    if (!roleId) return setError("Please select a role.");
    const payload = { full_name: fullName, username, role_id: roleId, department_id: form.department_id ? Number(form.department_id) : null };
    if (!editing) {
      if (form.password.length < 12) return setError("Password must contain at least 12 characters.");
      payload.password = form.password;
    }

    setBusy(true);
    try {
      await api(editing ? `/users/${user.id}` : "/users", { method: editing ? "PATCH" : "POST", body: payload });
      await onSaved(editing ? "User updated successfully." : "User created successfully.");
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={editing ? "Edit staff account" : "Create staff account"}
      subtitle={editing ? `Update ${user.full_name}'s details.` : "Add a new hospital staff member."}
      onClose={onClose} busy={busy}
      footer={<>
        <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Cancel</button>
        <button type="submit" form="user-form" className="btn btn-primary" disabled={busy}>{busy && <Spinner small />} {editing ? "Save changes" : "Create user"}</button>
      </>}
    >
      <Alert>{error}</Alert>
      <form id="user-form" onSubmit={submit} noValidate>
        <div className="form-grid">
          <Field label="Full name" htmlFor="u-name"><input id="u-name" className="input" value={form.full_name} onChange={set("full_name")} /></Field>
          <Field label="Username" htmlFor="u-username"><input id="u-username" className="input" autoComplete="off" value={form.username} onChange={set("username")} /></Field>
          <Field label="Role" htmlFor="u-role">
            <select id="u-role" className="select" value={form.role_id} onChange={set("role_id")}>
              <option value="">Select role</option>
              {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </Field>
          <Field label="Department" htmlFor="u-dept">
            <select id="u-dept" className="select" value={form.department_id} onChange={set("department_id")}>
              <option value="">No department</option>
              {options.map((d) => <option key={d.id} value={d.id}>{d.name}{d.is_active ? "" : " (inactive)"}</option>)}
            </select>
          </Field>
          {!editing && (
            <div className="full">
              <Field label="Temporary password" htmlFor="u-pass" hint="At least 12 characters.">
                <input id="u-pass" type="password" className="input" autoComplete="new-password" value={form.password} onChange={set("password")} />
              </Field>
            </div>
          )}
        </div>
      </form>
    </Modal>
  );
}

export default function UsersPage() {
  const toast = useToast();
  const [users, setUsers] = useState([]);
  const [roles, setRoles] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState({ q: "", role: "", status: "", dept: "" });
  const [page, setPage] = useState(1);
  const [formFor, setFormFor] = useState(null); // undefined=closed, null=create, user=edit
  const [formOpen, setFormOpen] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const [roleList, deptList, userList] = await Promise.all([api("/users/roles"), fetchAll("/departments"), fetchAll("/users")]);
      setRoles(roleList); setDepartments(deptList); setUsers(userList);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const deptName = (id) => (id ? departments.find((d) => d.id === id)?.name || `#${id}` : "—");
  const filtered = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    return users.filter((u) => {
      if (q && !`${u.full_name} ${u.username}`.toLowerCase().includes(q)) return false;
      if (filters.role && String(u.role_id) !== filters.role) return false;
      if (filters.status && String(u.is_active) !== (filters.status === "active" ? "true" : "false")) return false;
      if (filters.dept === "none") return u.department_id === null;
      if (filters.dept && String(u.department_id) !== filters.dept) return false;
      return true;
    });
  }, [users, filters]);

  const pageRows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const setFilter = (key) => (event) => { setFilters((f) => ({ ...f, [key]: event.target.value })); setPage(1); };
  const active = users.filter((u) => u.is_active).length;

  async function runConfirm() {
    setConfirmBusy(true); setConfirmError("");
    try {
      if (confirm.kind === "status") {
        await api(`/users/${confirm.user.id}/status`, { method: "PATCH", body: { is_active: !confirm.user.is_active } });
        toast.success(`Account ${confirm.user.is_active ? "deactivated" : "activated"} successfully.`);
      } else {
        await api(`/users/${confirm.user.id}/unlock`, { method: "POST" });
        toast.success("Account lockout cleared successfully.");
      }
      setConfirm(null);
      await load();
    } catch (e) {
      if (!e.redirecting) setConfirmError(e.message);
    } finally {
      setConfirmBusy(false);
    }
  }

  const confirmText = confirm && (confirm.kind === "unlock"
    ? { title: "Unlock staff account", message: `Clear the failed-login lockout for ${confirm.user.full_name}?`, label: "Unlock account" }
    : { title: `${confirm.user.is_active ? "Deactivate" : "Activate"} account`, message: `Are you sure you want to ${confirm.user.is_active ? "deactivate" : "activate"} ${confirm.user.full_name}'s account?`, label: confirm.user.is_active ? "Deactivate" : "Activate" });

  return (
    <AppShell title="User Management" subtitle="Administration / User Management"
      actions={<button type="button" className="btn btn-primary" onClick={() => { setFormFor(null); setFormOpen(true); }}><i className="bi bi-plus-lg" /> Add user</button>}>
      <Alert>{error}</Alert>
      <div className="grid grid-stats">
        <StatCard icon="bi-people" label="Total users" value={users.length} />
        <StatCard icon="bi-person-check" label="Active users" value={active} />
        <StatCard icon="bi-person-dash" label="Inactive users" value={users.length - active} />
        <StatCard icon="bi-shield-lock" label="Roles" value={roles.length} />
      </div>

      <section className="card">
        <div className="toolbar">
          <div className="input-icon"><i className="bi bi-search" aria-hidden="true" /><input className="input" placeholder="Search name or username" aria-label="Search users" value={filters.q} onChange={setFilter("q")} /></div>
          <select className="select" aria-label="Filter by role" value={filters.role} onChange={setFilter("role")}><option value="">All roles</option>{roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
          <select className="select" aria-label="Filter by status" value={filters.status} onChange={setFilter("status")}><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select>
          <select className="select" aria-label="Filter by department" value={filters.dept} onChange={setFilter("dept")}><option value="">All departments</option><option value="none">No department</option>{departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          <IconButton icon="bi-arrow-clockwise" title="Refresh" onClick={load} />
        </div>

        {loading ? <LoadingBlock text="Loading users..." /> : pageRows.length === 0 ? (
          <EmptyState icon="bi-people" title="No users found">Try changing the search or filters.</EmptyState>
        ) : (
          <div className="table-wrap" role="region" aria-label="Users" tabIndex={0}>
            <table aria-label="Users">
              <thead><tr><th scope="col">Staff member</th><th scope="col">Role</th><th scope="col">Department</th><th scope="col">Status</th><th scope="col">Created</th><th scope="col">Actions</th></tr></thead>
              <tbody>
                {pageRows.map((u) => (
                  <tr key={u.id}>
                    <th scope="row"><div className="person"><span className="avatar">{initials(u.full_name || u.username)}</span><div><span className="cell-strong">{u.full_name}</span><span className="cell-sub">@{u.username}</span></div></div></th>
                    <td><span className="badge badge-role">{u.role}</span></td>
                    <td>{deptName(u.department_id)}</td>
                    <td><StatusBadge value={u.is_active ? "Active" : "Inactive"} /></td>
                    <td>{formatDate(u.created_at)}</td>
                    <td><div className="row-actions">
                      <IconButton icon="bi-pencil" title="Edit user" onClick={() => { setFormFor(u); setFormOpen(true); }} />
                      <IconButton icon={u.is_active ? "bi-person-x" : "bi-person-check"} tone={u.is_active ? "danger" : undefined} title={u.is_active ? "Deactivate account" : "Activate account"} onClick={() => setConfirm({ kind: "status", user: u })} />
                      <IconButton icon="bi-unlock" title="Unlock account" onClick={() => setConfirm({ kind: "unlock", user: u })} />
                    </div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!loading && <Pagination page={page} pageSize={PAGE_SIZE} total={filtered.length} onPage={setPage} />}
      </section>

      {formOpen && (
        <UserForm user={formFor} roles={roles} departments={departments} onClose={() => setFormOpen(false)}
          onSaved={async (message) => { setFormOpen(false); await load(); toast.success(message); }} />
      )}
      {confirm && (
        <ConfirmDialog title={confirmText.title} message={confirmText.message} confirmLabel={confirmText.label}
          danger={confirm.kind === "status" && confirm.user.is_active} busy={confirmBusy} error={confirmError}
          onConfirm={runConfirm} onCancel={() => { setConfirm(null); setConfirmError(""); }} />
      )}
    </AppShell>
  );
}
