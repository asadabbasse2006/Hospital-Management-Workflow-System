import { useCallback, useEffect, useMemo, useState } from "react";
import { api, fetchAll } from "../api/client";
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
import { formatCurrency, formatDate, initials } from "../lib/format";

const PAGE_SIZE = 10;
import { paginate } from "../lib/pagination";

function FeeModal({ doctor, onClose, onSaved }) {
  const [fee, setFee] = useState(String(doctor.consultation_fee ?? "0.00"));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    const parsed = Number(fee);
    if (fee.trim() === "" || Number.isNaN(parsed) || parsed < 0) {
      return setError("Enter a valid non-negative consultation fee.");
    }
    setBusy(true);
    try {
      await api(`/doctors/${doctor.id}/fee`, {
        method: "PATCH",
        body: { consultation_fee: parsed.toFixed(2) },
      });
      await onSaved(`Consultation fee updated for ${doctor.full_name}.`);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Update Consultation Fee"
      subtitle={`${doctor.full_name} (@${doctor.username})`}
      size="sm"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="doctor-fee-form" className="btn btn-primary" disabled={busy}>
            {busy && <Spinner small />} Save fee
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <form id="doctor-fee-form" onSubmit={submit} noValidate>
        <Field label="Consultation fee (PKR)" htmlFor="doc-fee" required hint="Must be 0.00 or greater (up to 2 decimal places).">
          <input
            id="doc-fee"
            type="number"
            min="0"
            step="0.01"
            className="input"
            value={fee}
            onChange={(e) => setFee(e.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}

export default function DoctorsPage() {
  const toast = useToast();
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState({ q: "", status: "" });
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(null);

  const load = useCallback(async () => {
    setError("");
    try {
      setDoctors(await fetchAll("/doctors"));
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    return doctors.filter((d) => {
      if (q && !`${d.full_name} ${d.username} ${d.department || ""}`.toLowerCase().includes(q)) {
        return false;
      }
      if (filters.status === "active" && !d.is_active) return false;
      if (filters.status === "inactive" && d.is_active) return false;
      return true;
    });
  }, [doctors, filters]);

  const pageRows = paginate(filtered, page, PAGE_SIZE);
  const activeCount = doctors.filter((d) => d.is_active).length;

  return (
    <AppShell
      title="Doctors & Consultation Fees"
      subtitle="Administration / Doctor Profiles"
      actions={
        <button type="button" className="btn btn-light" onClick={() => { setLoading(true); load(); }} disabled={loading}>
          <i className="bi bi-arrow-clockwise" aria-hidden="true" /> Refresh
        </button>
      }
    >
      <Alert>{error}</Alert>

      <div className="grid grid-stats">
        <StatCard icon="bi-person-badge" label="Total doctors" value={doctors.length} />
        <StatCard icon="bi-person-check" label="Active doctors" value={activeCount} tone="success" />
        <StatCard icon="bi-person-dash" label="Inactive doctors" value={doctors.length - activeCount} />
      </div>

      <section className="card">
        <div className="toolbar">
          <div className="input-icon">
            <i className="bi bi-search" aria-hidden="true" />
            <input
              className="input"
              placeholder="Search doctor name, username, or department"
              aria-label="Search doctors"
              value={filters.q}
              onChange={(e) => { setFilters((f) => ({ ...f, q: e.target.value })); setPage(1); }}
            />
          </div>
          <select
            className="select"
            aria-label="Filter by status"
            value={filters.status}
            onChange={(e) => { setFilters((f) => ({ ...f, status: e.target.value })); setPage(1); }}
          >
            <option value="">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </div>

        {loading ? (
          <LoadingBlock text="Loading doctors..." />
        ) : pageRows.length === 0 ? (
          <EmptyState icon="bi-person-badge" title="No doctors found">
            Create staff accounts with the Doctor role in User Management, or adjust your filters.
          </EmptyState>
        ) : (
          <div className="table-wrap" role="region" aria-label="Doctors" tabIndex={0}>
            <table aria-label="Doctors">
              <thead>
                <tr>
                  <th scope="col">Doctor</th>
                  <th scope="col">Department</th>
                  <th scope="col">Consultation Fee</th>
                  <th scope="col">Status</th>
                  <th scope="col">Created</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((d) => (
                  <tr key={d.id}>
                    <th scope="row">
                      <div className="person">
                        <span className="avatar">{initials(d.full_name || d.username)}</span>
                        <div>
                          <span className="cell-strong">{d.full_name}</span>
                          <span className="cell-sub">@{d.username} · User #{d.user_id}</span>
                        </div>
                      </div>
                    </th>
                    <td>{d.department || "Unassigned"}</td>
                    <td className="cell-strong">{formatCurrency(d.consultation_fee)}</td>
                    <td><StatusBadge value={d.is_active ? "Active" : "Inactive"} /></td>
                    <td>{formatDate(d.created_at)}</td>
                    <td>
                      <IconButton icon="bi-cash-coin" title="Edit consultation fee" onClick={() => setEditing(d)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!loading && <Pagination page={page} pageSize={PAGE_SIZE} total={filtered.length} onPage={setPage} />}
      </section>

      {editing && (
        <FeeModal
          doctor={editing}
          onClose={() => setEditing(null)}
          onSaved={async (msg) => {
            setEditing(null);
            await load();
            toast.success(msg);
          }}
        />
      )}
    </AppShell>
  );
}

