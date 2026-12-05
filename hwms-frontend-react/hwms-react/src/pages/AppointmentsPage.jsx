import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, fetchAll } from "../api/client";
import { getReference } from "../lib/referenceCache";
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
  Pagination,
  Spinner,
  StatCard,
  StatusBadge,
} from "../components/ui";
import { ROLES } from "../config";
import { formatDateTime, toLocalDateTimeInput } from "../lib/format";

const PAGE_SIZE = 10;
import { paginate } from "../lib/pagination";

function PatientPicker({ selected, onSelect }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState([]);
  const [error, setError] = useState("");
  const timer = useRef(null);

  function change(value) {
    setQ(value);
    clearTimeout(timer.current);
    if (value.trim().length < 2) { setResults([]); return; }
    timer.current = setTimeout(async () => {
      try { setResults((await api(`/patients/search?query=${encodeURIComponent(value.trim())}`)) || []); setError(""); }
      catch (e) { if (!e.redirecting) setError(e.message); }
    }, 300);
  }
  useEffect(() => () => clearTimeout(timer.current), []);

  if (selected) {
    return (
      <div className="picked" style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
        <span>{selected.patient_name} — {selected.patient_id}</span>
        {onSelect && <button type="button" className="btn btn-light btn-sm" onClick={() => onSelect(null)}>Change</button>}
      </div>
    );
  }
  return (
    <>
      <div className="input-icon" style={{ flex: "none" }}>
        <i className="bi bi-search" aria-hidden="true" />
        <input
          id="a-patient"
          className="input"
          placeholder="Search by Patient ID (PAT-...), 13-digit CNIC, or phone"
          value={q}
          onChange={(e) => change(e.target.value)}
          autoComplete="off"
        />
      </div>
      {error && <span className="field-error">{error}</span>}
      {q.trim().length >= 2 && (
        <div className="picker">
          {results.length === 0 ? <div style={{ padding: 12 }} className="cell-sub">No matching patients found.</div>
            : results.map((p) => (
              <button type="button" key={p.id} onClick={() => onSelect(p)}>
                <span className="cell-strong">{p.patient_name}</span>
                <span className="cell-sub">{p.patient_id} · {p.phone || p.cnic || "No contact"}</span>
              </button>))}
        </div>
      )}
    </>
  );
}

function AppointmentForm({ appointment, doctors, user, onClose, onSaved }) {
  const editing = Boolean(appointment);
  const isDoctor = user.role === ROLES.DOCTOR;
  const [patient, setPatient] = useState(
    editing
      ? { id: appointment.patient_id, patient_id: appointment.patient_business_id, patient_name: appointment.patient_name }
      : null,
  );
  const [doctorId, setDoctorId] = useState(editing ? String(appointment.doctor_id) : isDoctor ? String(user.id) : "");
  const [when, setWhen] = useState(editing ? toLocalDateTimeInput(appointment.appointment_datetime) : "");
  const [status, setStatus] = useState("Pending");
  const [notes, setNotes] = useState(appointment?.notes || "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (!Number(doctorId) || !when) return setError("Please complete all required fields.");
    const parsedDate = new Date(when);
    if (Number.isNaN(parsedDate.getTime())) return setError("Enter a valid date and time.");
    if (parsedDate <= new Date()) return setError("Appointment date and time must be in the future.");
    const payload = { doctor_id: Number(doctorId), appointment_datetime: parsedDate.toISOString(), notes: notes.trim() || null };
    setBusy(true);
    try {
      if (editing) {
        await api(`/appointments/${appointment.id}`, { method: "PATCH", body: payload });
      } else {
        if (!patient) throw new Error("Please select a patient.");
        await api("/appointments", {
          method: "POST",
          body: { ...payload, patient_id: patient.id, status: isDoctor ? "Pending" : status },
        });
      }
      await onSaved();
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={editing ? "Edit appointment" : "New appointment"}
      size="lg"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="appt-form" className="btn btn-primary" disabled={busy}>
            {busy && <Spinner small />} {editing ? "Save changes" : "Save appointment"}
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <form id="appt-form" onSubmit={submit} noValidate>
        <Field label="Patient" htmlFor="a-patient" required>
          <PatientPicker selected={patient} onSelect={editing ? undefined : setPatient} />
        </Field>
        <div className="form-grid">
          <Field label="Doctor" htmlFor="a-doctor" required>
            <select id="a-doctor" className="select" value={doctorId} disabled={isDoctor} onChange={(e) => setDoctorId(e.target.value)}>
              <option value="">Select doctor</option>
              {isDoctor && <option value={user.id}>{user.full_name}</option>}
              {doctors.map((d) => (
                <option key={d.user_id ?? d.id} value={d.user_id ?? d.id}>
                  {d.full_name || d.doctor_name || d.name || `Doctor #${d.user_id ?? d.id}`}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Date and time" htmlFor="a-when" required>
            <input id="a-when" type="datetime-local" className="input" value={when} onChange={(e) => setWhen(e.target.value)} />
          </Field>
          {!editing && (
            <Field label="Status" htmlFor="a-status">
              <select id="a-status" className="select" value={isDoctor ? "Pending" : status} disabled={isDoctor} onChange={(e) => setStatus(e.target.value)}>
                <option>Pending</option>
                <option>Booked</option>
              </select>
            </Field>
          )}
          <div className="full">
            <Field label="Notes" htmlFor="a-notes">
              <textarea id="a-notes" className="textarea" placeholder="Optional appointment notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          </div>
        </div>
      </form>
    </Modal>
  );
}

export default function AppointmentsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [appointments, setAppointments] = useState([]);
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState({ q: "", status: "", date: "" });
  const [page, setPage] = useState(1);
  const [form, setForm] = useState({ open: false, appointment: null });
  const [detail, setDetail] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState("");
  const [arrival, setArrival] = useState(null);

  const load = useCallback(async () => {
    setError("");
    try { setAppointments(await fetchAll("/appointments")); }
    catch (e) { if (!e.redirecting) setError(e.message); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    load();
    if (user.role !== ROLES.DOCTOR) {
      getReference("/doctors?is_active=true")
        .then(setDoctors)
        .catch((e) => { if (!e.redirecting) setError(e.message); });
    }
  }, [load, user.role]);

  const filtered = useMemo(() => {
    const q = filters.q.trim().toLowerCase();
    return appointments.filter((a) => {
      const text = [a.patient_name, a.patient_business_id, a.patient_phone, a.doctor_name, String(a.id)].join(" ").toLowerCase();
      return (!q || text.includes(q)) && (!filters.status || a.status === filters.status)
        && (!filters.date || String(a.appointment_datetime).slice(0, 10) === filters.date);
    });
  }, [appointments, filters]);

  const rows = paginate(filtered, page, PAGE_SIZE);
  const count = (s) => filtered.filter((a) => a.status === s).length;
  const setFilter = (k) => (e) => { setFilters((f) => ({ ...f, [k]: e.target.value })); setPage(1); };
  const canArriveRole = [ROLES.ADMIN, ROLES.RECEPTIONIST].includes(user.role);

  async function runConfirm() {
    setConfirmBusy(true);
    setConfirmError("");
    try {
      const { kind, appointment } = confirm;
      if (kind === "confirm") {
        await api(`/appointments/${appointment.id}/status`, { method: "PATCH", body: { status: "Booked" } });
        toast.success("Appointment confirmed successfully.");
      } else {
        setArrival((await api(`/appointments/${appointment.id}/arrive`, { method: "POST" })).visit);
      }
      setConfirm(null);
      await load();
    } catch (e) {
      if (!e.redirecting) setConfirmError(e.message);
    } finally { setConfirmBusy(false); }
  }

  return (
    <AppShell
      title="Appointments"
      subtitle="Schedule and manage patient appointments"
      actions={
        <>
          <button type="button" className="btn btn-light" onClick={() => { setLoading(true); load(); }}>
            <i className="bi bi-arrow-clockwise" /> <span>Refresh</span>
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setForm({ open: true, appointment: null })}>
            <i className="bi bi-plus-lg" /> New appointment
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <div className="grid grid-stats">
        <StatCard icon="bi-calendar3" label="Total loaded" value={filtered.length} />
        <StatCard icon="bi-hourglass-split" label="Pending" value={count("Pending")} />
        <StatCard icon="bi-calendar2-check" label="Booked" value={count("Booked")} />
        <StatCard icon="bi-person-check" label="Arrived" value={count("Arrived")} />
      </div>

      <section className="card">
        <div className="toolbar">
          <div className="input-icon">
            <i className="bi bi-search" aria-hidden="true" />
            <input className="input" placeholder="Search patient, phone or doctor" aria-label="Search appointments" value={filters.q} onChange={setFilter("q")} />
          </div>
          <select className="select" aria-label="Filter by status" value={filters.status} onChange={setFilter("status")}>
            <option value="">All statuses</option>
            <option>Pending</option>
            <option>Booked</option>
            <option>Arrived</option>
            <option>Completed</option>
          </select>
          <input type="date" className="input" style={{ width: "auto", flex: "0 1 170px" }} aria-label="Filter by date" value={filters.date} onChange={setFilter("date")} />
          <button type="button" className="btn btn-light" onClick={() => { setFilters({ q: "", status: "", date: "" }); setPage(1); }}>Clear</button>
        </div>

        {loading ? <LoadingBlock text="Loading appointments..." /> : rows.length === 0 ? (
          <EmptyState icon="bi-calendar2-x" title="No appointments found">Create an appointment or adjust the filters.</EmptyState>
        ) : (
          <div className="table-wrap" role="region" aria-label="Appointments" tabIndex={0}>
            <table aria-label="Appointments">
              <thead><tr><th scope="col">Appointment</th><th scope="col">Patient</th><th scope="col">Doctor</th><th scope="col">Date and time</th><th scope="col">Status</th><th scope="col">Actions</th></tr></thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id}>
                    <th scope="row"><span className="cell-strong">#{a.id}</span><span className="cell-sub">{a.patient_business_id}</span></th>
                    <td><span className="cell-strong">{a.patient_name}</span><span className="cell-sub">{a.patient_phone || "No phone"}</span></td>
                    <td className="cell-strong">{a.doctor_name}</td>
                    <td>{formatDateTime(a.appointment_datetime)}</td>
                    <td><StatusBadge value={a.status} /></td>
                    <td>
                      <div className="row-actions">
                        <IconButton icon="bi-eye" title="View details" onClick={() => setDetail(a)} />
                        {a.status !== "Completed" && <IconButton icon="bi-pencil" title="Edit" onClick={() => setForm({ open: true, appointment: a })} />}
                        {a.status === "Pending" && user.role !== ROLES.DOCTOR && <IconButton icon="bi-check2-circle" title="Confirm booking" onClick={() => setConfirm({ kind: "confirm", appointment: a })} />}
                        {["Pending", "Booked"].includes(a.status) && canArriveRole && <IconButton icon="bi-person-check" title="Register arrival" onClick={() => setConfirm({ kind: "arrive", appointment: a })} />}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!loading && <Pagination page={page} pageSize={PAGE_SIZE} total={filtered.length} onPage={setPage} />}
      </section>

      {form.open && (
        <AppointmentForm
          appointment={form.appointment}
          doctors={doctors}
          user={user}
          onClose={() => setForm({ open: false, appointment: null })}
          onSaved={async () => {
            setForm({ open: false, appointment: null });
            await load();
            toast.success("Appointment saved successfully.");
          }}
        />
      )}

      {detail && (
        <Modal
          title={`Appointment #${detail.id}`}
          subtitle={formatDateTime(detail.appointment_datetime)}
          onClose={() => setDetail(null)}
          footer={<button type="button" className="btn btn-light" onClick={() => setDetail(null)}>Close</button>}
        >
          <dl className="detail-list">
            <div><dt>Patient</dt><dd>{detail.patient_name} ({detail.patient_business_id})</dd></div>
            <div><dt>Phone</dt><dd>{detail.patient_phone || "—"}</dd></div>
            <div><dt>Doctor</dt><dd>{detail.doctor_name}</dd></div>
            <div><dt>Status</dt><dd><StatusBadge value={detail.status} /></dd></div>
            <div><dt>Scheduled For</dt><dd>{formatDateTime(detail.appointment_datetime)}</dd></div>
            <div><dt>Created</dt><dd>{formatDateTime(detail.created_at)}</dd></div>
          </dl>
          <div className="subcard">
            <strong style={{ display: "block", marginBottom: 4 }}>Notes</strong>
            <span>{detail.notes || "No notes recorded."}</span>
          </div>
        </Modal>
      )}

      {confirm && (
        <ConfirmDialog
          title={confirm.kind === "confirm" ? "Confirm appointment?" : "Register arrival?"}
          message={confirm.kind === "confirm" ? "Confirm this appointment booking?" : "Register patient arrival and create a linked visit?"}
          confirmLabel={confirm.kind === "confirm" ? "Confirm booking" : "Register arrival"}
          busy={confirmBusy}
          error={confirmError}
          onConfirm={runConfirm}
          onCancel={() => { setConfirm(null); setConfirmError(""); }}
        />
      )}
      {arrival && (
        <Modal
          title="Arrival registered"
          size="sm"
          onClose={() => setArrival(null)}
          footer={<button type="button" className="btn btn-primary" onClick={() => setArrival(null)}>Done</button>}
        >
          <p>A linked visit was created.</p>
          <dl className="detail-list">
            <div><dt>Visit ID</dt><dd>{arrival.visit_id}</dd></div>
            <div><dt>Status</dt><dd>{arrival.status}</dd></div>
          </dl>
        </Modal>
      )}
    </AppShell>
  );
}
