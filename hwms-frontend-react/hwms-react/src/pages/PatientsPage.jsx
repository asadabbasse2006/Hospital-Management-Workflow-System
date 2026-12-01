import { useCallback, useEffect, useMemo, useState } from "react";
import { api, fetchAll } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import AppShell from "../components/AppShell";
import { useToast } from "../components/Toast";
import { Alert, EmptyState, Field, IconButton, LoadingBlock, Modal, Spinner, StatCard, StatusBadge } from "../components/ui";
import { ROLES } from "../config";
import { formatDate } from "../lib/format";

const GENDERS = ["Male", "Female", "Other"];
const VISIT_STATUSES = ["With Doctor", "Lab Tests", "Pharmacy", "Printing", "Completed"];
const doctorLabel = (d) => d.full_name || d.doctor_name || d.name || `Doctor #${d.id}`;

function DoctorSelect({ id, doctors, value, onChange }) {
  return (
    <select id={id} className="select" value={value} onChange={onChange}>
      <option value="">Select doctor</option>
      {doctors.map((d) => <option key={d.id} value={d.id}>{doctorLabel(d)}</option>)}
    </select>
  );
}

function SubmitFooter({ formId, busy, label, onClose }) {
  return (
    <>
      <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Cancel</button>
      <button type="submit" form={formId} className="btn btn-primary" disabled={busy}>{busy && <Spinner small />} {label}</button>
    </>
  );
}

function RegisterModal({ doctors, onClose, onDone }) {
  const [f, setF] = useState({ patient_name: "", cnic: "", father_or_husband_name: "", location: "", phone: "", date_of_birth: "", gender: "", address: "", doctor_id: "", priority: "Normal" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (f.patient_name.trim().length < 2) return setError("Enter the patient's name.");
    if (!f.cnic.trim() && !f.phone.trim()) return setError("Enter either a CNIC or a phone number.");
    if (!Number(f.doctor_id)) return setError("Please select a doctor.");
    const payload = {
      patient_name: f.patient_name.trim(), cnic: f.cnic.trim() || null, father_or_husband_name: f.father_or_husband_name.trim() || null,
      location: f.location.trim() || null, phone: f.phone.trim() || null, date_of_birth: f.date_of_birth || null,
      gender: f.gender || null, address: f.address.trim() || null, doctor_id: Number(f.doctor_id), priority: f.priority,
    };
    setBusy(true);
    try {
      const result = await api("/patients/register-with-visit", { method: "POST", body: payload });
      await onDone(result);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal title="Register patient" subtitle="Creates the patient record and their first visit." size="lg" onClose={onClose} busy={busy}
      footer={<SubmitFooter formId="reg-form" busy={busy} label="Register patient" onClose={onClose} />}>
      <Alert>{error}</Alert>
      <form id="reg-form" onSubmit={submit} noValidate>
        <div className="form-grid">
          <Field label="Patient name" htmlFor="r-name"><input id="r-name" className="input" value={f.patient_name} onChange={set("patient_name")} /></Field>
          <Field label="Father / husband name" htmlFor="r-father"><input id="r-father" className="input" value={f.father_or_husband_name} onChange={set("father_or_husband_name")} /></Field>
          <Field label="CNIC" htmlFor="r-cnic" hint="CNIC or phone is required."><input id="r-cnic" className="input" value={f.cnic} onChange={set("cnic")} /></Field>
          <Field label="Phone" htmlFor="r-phone"><input id="r-phone" className="input" value={f.phone} onChange={set("phone")} /></Field>
          <Field label="Date of birth" htmlFor="r-dob"><input id="r-dob" type="date" className="input" value={f.date_of_birth} onChange={set("date_of_birth")} /></Field>
          <Field label="Gender" htmlFor="r-gender">
            <select id="r-gender" className="select" value={f.gender} onChange={set("gender")}><option value="">Select</option>{GENDERS.map((g) => <option key={g}>{g}</option>)}</select>
          </Field>
          <Field label="Location" htmlFor="r-loc"><input id="r-loc" className="input" value={f.location} onChange={set("location")} /></Field>
          <Field label="Address" htmlFor="r-addr"><input id="r-addr" className="input" value={f.address} onChange={set("address")} /></Field>
          <Field label="Doctor" htmlFor="r-doc"><DoctorSelect id="r-doc" doctors={doctors} value={f.doctor_id} onChange={set("doctor_id")} /></Field>
          <Field label="Priority" htmlFor="r-pri">
            <select id="r-pri" className="select" value={f.priority} onChange={set("priority")}><option>Normal</option><option>Emergency</option></select>
          </Field>
        </div>
      </form>
    </Modal>
  );
}

function EditModal({ patient, onClose, onDone }) {
  const [f, setF] = useState({
    patient_name: patient.patient_name || "", father_or_husband_name: patient.father_or_husband_name || "", phone: patient.phone || "",
    date_of_birth: patient.date_of_birth ? String(patient.date_of_birth).slice(0, 10) : "", gender: patient.gender || "",
    location: patient.location || "", address: patient.address || "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (f.patient_name.trim().length < 2) return setError("Enter the patient's name.");
    // CNIC is intentionally omitted: the backend update schema does not allow it.
    const payload = {
      patient_name: f.patient_name.trim(), father_or_husband_name: f.father_or_husband_name.trim() || null, phone: f.phone.trim() || null,
      date_of_birth: f.date_of_birth || null, gender: f.gender.trim() || null, location: f.location.trim() || null, address: f.address.trim() || null,
    };
    setBusy(true);
    try {
      await api(`/patients/${encodeURIComponent(patient.patient_id)}`, { method: "PATCH", body: payload });
      await onDone();
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal title="Edit patient" subtitle={`${patient.patient_id} · CNIC cannot be changed`} size="lg" onClose={onClose} busy={busy}
      footer={<SubmitFooter formId="edit-form" busy={busy} label="Save changes" onClose={onClose} />}>
      <Alert>{error}</Alert>
      <form id="edit-form" onSubmit={submit} noValidate>
        <div className="form-grid">
          <Field label="Patient name" htmlFor="e-name"><input id="e-name" className="input" value={f.patient_name} onChange={set("patient_name")} /></Field>
          <Field label="Father / husband name" htmlFor="e-father"><input id="e-father" className="input" value={f.father_or_husband_name} onChange={set("father_or_husband_name")} /></Field>
          <Field label="Phone" htmlFor="e-phone"><input id="e-phone" className="input" value={f.phone} onChange={set("phone")} /></Field>
          <Field label="Date of birth" htmlFor="e-dob"><input id="e-dob" type="date" className="input" value={f.date_of_birth} onChange={set("date_of_birth")} /></Field>
          <Field label="Gender" htmlFor="e-gender">
            <select id="e-gender" className="select" value={f.gender} onChange={set("gender")}><option value="">Select</option>{GENDERS.map((g) => <option key={g}>{g}</option>)}</select>
          </Field>
          <Field label="Location" htmlFor="e-loc"><input id="e-loc" className="input" value={f.location} onChange={set("location")} /></Field>
          <div className="full"><Field label="Address" htmlFor="e-addr"><input id="e-addr" className="input" value={f.address} onChange={set("address")} /></Field></div>
        </div>
      </form>
    </Modal>
  );
}

function VisitModal({ patient, doctors, onClose, onDone }) {
  const [doctorId, setDoctorId] = useState("");
  const [priority, setPriority] = useState("Normal");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (!Number(doctorId)) return setError("Please select a doctor.");
    setBusy(true);
    try {
      const result = await api(`/patients/${encodeURIComponent(patient.patient_id)}/visits`, { method: "POST", body: { doctor_id: Number(doctorId), priority } });
      await onDone(result);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }
  return (
    <Modal title="Create visit" subtitle={`${patient.patient_name} · ${patient.patient_id}`} size="sm" onClose={onClose} busy={busy}
      footer={<SubmitFooter formId="visit-form" busy={busy} label="Create visit" onClose={onClose} />}>
      <Alert>{error}</Alert>
      <form id="visit-form" onSubmit={submit} noValidate>
        <Field label="Doctor" htmlFor="v-doc"><DoctorSelect id="v-doc" doctors={doctors} value={doctorId} onChange={(e) => setDoctorId(e.target.value)} /></Field>
        <Field label="Priority" htmlFor="v-pri"><select id="v-pri" className="select" value={priority} onChange={(e) => setPriority(e.target.value)}><option>Normal</option><option>Emergency</option></select></Field>
      </form>
    </Modal>
  );
}

function StatusModal({ visit, onClose, onDone }) {
  const [status, setStatus] = useState("With Doctor");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true); setError("");
    try {
      await api(`/patients/visits/${encodeURIComponent(visit.visit_id)}/status`, { method: "PATCH", body: { status, reason: reason.trim() || null } });
      await onDone();
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }
  return (
    <Modal title="Update visit status" subtitle={`Visit ${visit.visit_id}`} size="sm" onClose={onClose} busy={busy}
      footer={<SubmitFooter formId="status-form" busy={busy} label="Update status" onClose={onClose} />}>
      <Alert>{error}</Alert>
      <form id="status-form" onSubmit={submit} noValidate>
        <Field label="New status" htmlFor="s-status"><select id="s-status" className="select" value={status} onChange={(e) => setStatus(e.target.value)}>{VISIT_STATUSES.map((s) => <option key={s}>{s}</option>)}</select></Field>
        <Field label="Reason (optional)" htmlFor="s-reason"><textarea id="s-reason" className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </form>
    </Modal>
  );
}

function DetailsModal({ patient, onClose }) {
  const rows = [
    ["Patient ID", patient.patient_id], ["Patient name", patient.patient_name], ["CNIC", patient.cnic], ["Father / husband name", patient.father_or_husband_name],
    ["Phone", patient.phone], ["Date of birth", patient.date_of_birth ? formatDate(patient.date_of_birth) : null], ["Gender", patient.gender],
    ["Location", patient.location], ["Address", patient.address], ["Registered", formatDate(patient.created_at)],
  ];
  return (
    <Modal title="Patient details" size="lg" onClose={onClose} footer={<button type="button" className="btn btn-light" onClick={onClose}>Close</button>}>
      <dl className="detail-list">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || "—"}</dd></div>)}</dl>
    </Modal>
  );
}

export default function PatientsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const canRegister = user.role !== ROLES.DOCTOR;
  const loadsDoctors = [ROLES.ADMIN, ROLES.RECEPTIONIST].includes(user.role);

  const [doctors, setDoctors] = useState([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState(null); // null = no search yet
  const [searching, setSearching] = useState(false);
  const [queue, setQueue] = useState([]);
  const [queueLoading, setQueueLoading] = useState(true);
  const [queueError, setQueueError] = useState("");
  const [error, setError] = useState("");
  const [modal, setModal] = useState(null); // {type, ...}

  const doctorName = useMemo(() => {
    const map = new Map(doctors.map((d) => [d.id, doctorLabel(d)]));
    return (id) => map.get(id) || `#${id}`;
  }, [doctors]);

  const loadQueue = useCallback(async () => {
    setQueueError("");
    try { setQueue(await api("/patients/visits/queue")); }
    catch (e) { if (!e.redirecting) setQueueError(e.message); }
    finally { setQueueLoading(false); }
  }, []);

  useEffect(() => {
    loadQueue();
    if (loadsDoctors) {
      // This endpoint must allow both Admin and Receptionist (needs backend confirmation).
      fetchAll("/doctors?is_active=true").then(setDoctors).catch((e) => { if (!e.redirecting) setError(e.message); });
    }
  }, [loadQueue, loadsDoctors]);

  const search = useCallback(async (term) => {
    const q = (term ?? query).trim();
    if (!q) { setError("Enter a patient ID, name, CNIC or phone number to search."); return; }
    setError(""); setSearching(true);
    try { setResults(await api(`/patients/search?query=${encodeURIComponent(q)}`)); }
    catch (e) { if (!e.redirecting) setError(e.message); }
    finally { setSearching(false); }
  }, [query]);

  return (
    <AppShell title="Patients" subtitle="Patient directory and visit registration"
      actions={canRegister && <button type="button" className="btn btn-primary" onClick={() => setModal({ type: "register" })}><i className="bi bi-person-plus" /> Register patient</button>}>
      <Alert>{error}</Alert>
      <div className="grid grid-stats">
        <StatCard icon="bi-search" label="Search results" value={results ? results.length : 0} />
        <StatCard icon="bi-people" label="Queue entries" value={queue.length} />
      </div>

      <section className="card">
        <div className="card-head"><div><h2>Patient directory</h2><p>Search by patient ID, name, CNIC or phone</p></div></div>
        <form className="toolbar" onSubmit={(e) => { e.preventDefault(); search(); }}>
          <div className="input-icon"><i className="bi bi-search" /><input className="input" aria-label="Search patients" placeholder="Enter patient ID, name, CNIC or phone" value={query} onChange={(e) => setQuery(e.target.value)} /></div>
          <button type="submit" className="btn btn-primary" disabled={searching}>{searching && <Spinner small />} Search</button>
        </form>
        {searching ? <LoadingBlock text="Searching..." /> : results === null ? (
          <EmptyState icon="bi-person-vcard" title="Search for a patient">Enter a search term to find patients.</EmptyState>
        ) : results.length === 0 ? (
          <EmptyState icon="bi-person-x" title="No patients found">Check the spelling or try another identifier.</EmptyState>
        ) : (
          <div className="table-wrap"><table>
            <thead><tr><th>Patient ID</th><th>Name</th><th>CNIC</th><th>Phone</th><th>Gender</th><th>Actions</th></tr></thead>
            <tbody>{results.map((p) => (
              <tr key={p.id ?? p.patient_id}>
                <td className="cell-strong">{p.patient_id}</td><td>{p.patient_name}</td><td>{p.cnic || "—"}</td><td>{p.phone || "—"}</td><td>{p.gender || "—"}</td>
                <td><div className="row-actions">
                  <IconButton icon="bi-eye" title="View details" onClick={() => setModal({ type: "details", patient: p })} />
                  <IconButton icon="bi-pencil" title="Edit patient" onClick={() => setModal({ type: "edit", patient: p })} />
                  {canRegister && <IconButton icon="bi-clipboard2-plus" title="Create visit" onClick={() => setModal({ type: "visit", patient: p })} />}
                </div></td>
              </tr>))}</tbody>
          </table></div>
        )}
      </section>

      <section className="card">
        <div className="card-head">
          <div><h2>Visit queue</h2><p>Current visit workflow status</p></div>
          <button type="button" className="btn btn-light btn-sm" onClick={() => { setQueueLoading(true); loadQueue(); }}><i className="bi bi-arrow-clockwise" /> Refresh queue</button>
        </div>
        <Alert>{queueError}</Alert>
        {queueLoading ? <LoadingBlock text="Loading queue..." /> : queue.length === 0 ? (
          <EmptyState icon="bi-people" title="The queue is empty">New visits will appear here.</EmptyState>
        ) : (
          <div className="table-wrap"><table>
            <thead><tr><th>Visit ID</th><th>Patient</th><th>Doctor</th><th>Priority</th><th>Status</th><th>Created</th><th>Actions</th></tr></thead>
            <tbody>{queue.map((v) => (
              <tr key={v.visit_id}>
                <td className="cell-strong">{v.visit_id}</td><td>{v.patient_name}</td><td>{doctorName(v.doctor_id)}</td>
                <td><StatusBadge value={v.priority} /></td><td><StatusBadge value={v.status} /></td><td>{formatDate(v.created_at)}</td>
                <td><IconButton icon="bi-arrow-left-right" title="Update status" onClick={() => setModal({ type: "status", visit: v })} /></td>
              </tr>))}</tbody>
          </table></div>
        )}
      </section>

      {modal?.type === "register" && <RegisterModal doctors={doctors} onClose={() => setModal(null)}
        onDone={async (r) => { setModal(null); toast.success(`Patient ${r.patient.patient_id} registered. First visit ${r.visit.visit_id} created.`); setQuery(r.patient.patient_id); await Promise.all([search(r.patient.patient_id), loadQueue()]); }} />}
      {modal?.type === "edit" && <EditModal patient={modal.patient} onClose={() => setModal(null)} onDone={async () => { setModal(null); toast.success("Patient information updated successfully."); await search(); }} />}
      {modal?.type === "visit" && <VisitModal patient={modal.patient} doctors={doctors} onClose={() => setModal(null)}
        onDone={async (r) => { setModal(null); toast.success(`New visit ${r.visit.visit_id} created for ${r.patient.patient_name}.`); await loadQueue(); }} />}
      {modal?.type === "status" && <StatusModal visit={modal.visit} onClose={() => setModal(null)} onDone={async () => { setModal(null); toast.success("Visit status updated successfully."); await loadQueue(); }} />}
      {modal?.type === "details" && <DetailsModal patient={modal.patient} onClose={() => setModal(null)} />}
    </AppShell>
  );
}
