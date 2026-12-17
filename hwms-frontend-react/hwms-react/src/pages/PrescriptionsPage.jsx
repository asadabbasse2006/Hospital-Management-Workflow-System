import { useCallback, useEffect, useMemo, useState } from "react";
import { api, buildQuery, fetchAll } from "../api/client";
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
import { formatDateTime, formatDecimal } from "../lib/format";

const PAGE_SIZE = 10;
const RX_STATUSES = ["Draft", "Issued", "Partially Dispensed", "Completed", "Cancelled"];

function CreateRxModal({ completedVisits, onClose, onCreated }) {
  const [selectedVisitId, setSelectedVisitId] = useState("");
  const [consultationId, setConsultationId] = useState("");
  const [lookingUp, setLookingUp] = useState(false);
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function pickVisit(visitId) {
    setSelectedVisitId(visitId);
    setError("");
    if (!visitId) {
      setConsultationId("");
      return;
    }
    setLookingUp(true);
    try {
      const consult = await api(`/consultations/visits/${encodeURIComponent(visitId)}`);
      if (consult.status !== "Completed") {
        setError("Only Completed consultations can have prescriptions.");
        setConsultationId("");
      } else {
        setConsultationId(String(consult.id));
      }
    } catch (e) {
      if (!e.redirecting) setError(e.message || "No completed consultation found for this visit.");
      setConsultationId("");
    } finally {
      setLookingUp(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    setError("");
    const cId = Number(consultationId);
    if (!cId || cId <= 0) return setError("Select a completed visit or enter a valid Consultation ID.");
    setBusy(true);
    try {
      const created = await api("/pharmacy/prescriptions/", {
        method: "POST",
        body: { consultation_id: cId, notes: notes.trim() || null },
      });
      await onCreated(created);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title="New Prescription Draft"
      subtitle="Prescriptions are linked to a Completed consultation."
      size="md"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="create-rx-form" className="btn btn-primary" disabled={busy || lookingUp}>
            {busy && <Spinner small />} Create Draft
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <form id="create-rx-form" onSubmit={submit} noValidate>
        <Field label="Completed Visit (optional lookup)" htmlFor="rx-visit">
          <select
            id="rx-visit"
            className="select"
            value={selectedVisitId}
            onChange={(e) => pickVisit(e.target.value)}
          >
            <option value="">Select a completed visit...</option>
            {completedVisits.map((v) => (
              <option key={v.visit_id} value={v.visit_id}>
                {v.visit_id} — {v.patient_name} ({v.patient_business_id})
              </option>
            ))}
          </select>
        </Field>
        <Field label="Consultation ID" htmlFor="rx-consult-id" required hint={lookingUp ? "Resolving consultation ID..." : "Populated automatically when selecting a completed visit."}>
          <input
            id="rx-consult-id"
            type="number"
            min="1"
            className="input"
            value={consultationId}
            onChange={(e) => setConsultationId(e.target.value)}
          />
        </Field>
        <Field label="Prescription Notes" htmlFor="rx-notes">
          <textarea
            id="rx-notes"
            className="textarea"
            rows={3}
            placeholder="General instructions or clinical remarks..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}

function RxDetailModal({ prescriptionId, formulary = [], onClose, onChanged }) {
  const toast = useToast();
  const [rx, setRx] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notes, setNotes] = useState("");
  const [savingNotes, setSavingNotes] = useState(false);

  const [itemForm, setItemForm] = useState({
    medicine_id: "",
    dosage: "",
    route: "",
    frequency: "",
    duration_days: "",
    quantity: "",
    instructions: "",
  });
  const [addingItem, setAddingItem] = useState(false);
  const [removeTarget, setRemoveTarget] = useState(null);
  const [confirmIssue, setConfirmIssue] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api(`/pharmacy/prescriptions/${prescriptionId}`);
      setRx(data);
      setNotes(data.notes || "");
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [prescriptionId]);

  useEffect(() => {
    load();
  }, [load]);

  async function saveNotes(event) {
    event.preventDefault();
    setSavingNotes(true);
    setError("");
    try {
      const updated = await api(`/pharmacy/prescriptions/${prescriptionId}`, {
        method: "PATCH",
        body: { notes: notes.trim() || null },
      });
      setRx(updated);
      toast.success("Prescription notes updated.");
      await onChanged();
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setSavingNotes(false);
    }
  }

  async function addItem(event) {
    event.preventDefault();
    setError("");
    const medId = Number(itemForm.medicine_id);
    const qty = Number(itemForm.quantity);
    const dur = itemForm.duration_days.trim() ? Number(itemForm.duration_days) : null;

    if (!medId || medId <= 0) return setError("Enter a valid positive Medicine ID.");
    if (!itemForm.dosage.trim()) return setError("Enter dosage (e.g. 500mg).");
    if (!itemForm.frequency.trim()) return setError("Enter frequency (e.g. Twice daily).");
    if (Number.isNaN(qty) || qty <= 0) return setError("Enter a quantity greater than 0.");
    if (dur !== null && (Number.isNaN(dur) || dur <= 0 || !Number.isInteger(dur))) {
      return setError("Duration days must be a positive whole number.");
    }

    setAddingItem(true);
    try {
      await api(`/pharmacy/prescriptions/${prescriptionId}/items`, {
        method: "POST",
        body: {
          medicine_id: medId,
          dosage: itemForm.dosage.trim(),
          route: itemForm.route.trim() || null,
          frequency: itemForm.frequency.trim(),
          duration_days: dur,
          quantity: qty.toFixed(3),
          instructions: itemForm.instructions.trim() || null,
        },
      });
      setItemForm({
        medicine_id: "",
        dosage: "",
        route: "",
        frequency: "",
        duration_days: "",
        quantity: "",
        instructions: "",
      });
      toast.success("Medicine item added.");
      await load();
      await onChanged();
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setAddingItem(false);
    }
  }

  async function removeItem() {
    if (!removeTarget) return;
    setActionBusy(true);
    setActionError("");
    try {
      await api(`/pharmacy/prescriptions/${prescriptionId}/items/${removeTarget.id}`, {
        method: "DELETE",
      });
      setRemoveTarget(null);
      toast.success("Medicine item removed.");
      await load();
      await onChanged();
    } catch (e) {
      if (!e.redirecting) setActionError(e.message);
    } finally {
      setActionBusy(false);
    }
  }

  async function issueRx() {
    setActionBusy(true);
    setActionError("");
    try {
      const updated = await api(`/pharmacy/prescriptions/${prescriptionId}/issue`, {
        method: "POST",
      });
      setRx(updated);
      setConfirmIssue(false);
      toast.success(`Prescription ${updated.prescription_number} issued.`);
      await onChanged();
    } catch (e) {
      if (!e.redirecting) setActionError(e.message);
    } finally {
      setActionBusy(false);
    }
  }

  async function cancelRx(event) {
    event.preventDefault();
    if (cancelReason.trim().length < 3) {
      setActionError("Provide an audited cancellation reason (at least 3 characters).");
      return;
    }
    setActionBusy(true);
    setActionError("");
    try {
      const updated = await api(`/pharmacy/prescriptions/${prescriptionId}/cancel`, {
        method: "POST",
        body: { reason: cancelReason.trim() },
      });
      setRx(updated);
      setCancelOpen(false);
      setCancelReason("");
      toast.success(`Prescription ${updated.prescription_number} cancelled.`);
      await onChanged();
    } catch (e) {
      if (!e.redirecting) setActionError(e.message);
    } finally {
      setActionBusy(false);
    }
  }

  const isDraft = rx?.status === "Draft";
  const hasAnyDispensed = (rx?.items || []).some((it) => Number(it.dispensed_quantity || 0) > 0);
  const canCancel = rx && ["Draft", "Issued"].includes(rx.status) && !hasAnyDispensed;

  return (
    <Modal
      title={rx ? `Prescription ${rx.prescription_number}` : "Prescription"}
      subtitle={rx ? `${rx.patient_name ? `${rx.patient_name} (${rx.patient_business_id}) · Visit ${rx.visit_id} · ` : ""}Consultation #${rx.consultation_id} · Created ${formatDateTime(rx.created_at)}` : ""}
      size="xl"
      onClose={onClose}
      footer={
        <>
          {canCancel && (
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                setActionError("");
                setCancelReason("");
                setCancelOpen(true);
              }}
            >
              <i className="bi bi-x-circle" /> Cancel Prescription
            </button>
          )}
          {isDraft && rx.items.length > 0 && (
            <button type="button" className="btn btn-primary" onClick={() => { setActionError(""); setConfirmIssue(true); }}>
              <i className="bi bi-send-check" /> Issue Prescription
            </button>
          )}
          <button type="button" className="btn btn-light" onClick={onClose}>Close</button>
        </>
      }
    >
      <Alert>{error}</Alert>
      {loading ? (
        <LoadingBlock text="Loading prescription..." />
      ) : rx && (
        <>
          <dl className="detail-list">
            <div><dt>Prescription #</dt><dd>{rx.prescription_number}</dd></div>
            <div><dt>Status</dt><dd><StatusBadge value={rx.status} /></dd></div>
            <div><dt>Consultation ID</dt><dd>#{rx.consultation_id}</dd></div>
            <div><dt>Issued At</dt><dd>{formatDateTime(rx.issued_at)}</dd></div>
          </dl>

          {isDraft ? (
            <form onSubmit={saveNotes} className="subcard">
              <Field label="Prescription Notes" htmlFor="rx-edit-notes">
                <textarea
                  id="rx-edit-notes"
                  className="textarea"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </Field>
              <button type="submit" className="btn btn-light btn-sm" disabled={savingNotes}>
                {savingNotes && <Spinner small />} Save Notes
              </button>
            </form>
          ) : (
            <div className="subcard">
              <strong>Notes:</strong> {rx.notes || "None"}
            </div>
          )}

          <div>
            <h3 className="section-title" style={{ marginBottom: 8 }}>Prescribed Medicines ({rx.items.length})</h3>
            {rx.items.length === 0 ? (
              <p className="cell-sub">No medicines added yet.</p>
            ) : (
              <div className="table-wrap" role="region" aria-label={`Prescribed medicines for ${rx.prescription_number}`} tabIndex={0}>
                <table className="table-compact" aria-label={`Prescribed medicines for ${rx.prescription_number}`}>
                  <thead>
                    <tr>
                      <th scope="col">Medication</th>
                      <th scope="col">Dosage / Route</th>
                      <th scope="col">Frequency</th>
                      <th scope="col">Duration</th>
                      <th scope="col">Qty</th>
                      <th scope="col">Dispensed</th>
                      <th scope="col">Instructions</th>
                      {isDraft && <th scope="col">Action</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {rx.items.map((item) => (
                      <tr key={item.id}>
                        <th scope="row" className="cell-strong">
                          {item.medicine_name || item.generic_name || `#${item.medicine_id}`}
                          <span className="cell-sub">{item.strength ? `${item.strength} · ` : ""}{item.unit_of_measure}</span>
                        </th>
                        <td>{item.dosage}{item.route ? ` (${item.route})` : ""}</td>
                        <td>{item.frequency}</td>
                        <td>{item.duration_days ? `${item.duration_days} days` : "—"}</td>
                        <td className="cell-strong">{formatDecimal(item.quantity)}</td>
                        <td>{formatDecimal(item.dispensed_quantity)}</td>
                        <td>{item.instructions || "—"}</td>
                        {isDraft && (
                          <td>
                            <IconButton icon="bi-trash" tone="danger" title="Remove item" onClick={() => { setActionError(""); setRemoveTarget(item); }} />
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {isDraft && (
            <form onSubmit={addItem} className="subcard" noValidate>
              <h3 className="section-title" style={{ marginBottom: 8 }}>Add Medicine Item</h3>
              <div className="form-grid" style={{ marginTop: 12 }}>
                <Field label="Medication" htmlFor="rxi-med" required>
                  {formulary.length > 0 ? (
                    <select
                      id="rxi-med"
                      className="select"
                      value={itemForm.medicine_id}
                      onChange={(e) => setItemForm((f) => ({ ...f, medicine_id: e.target.value }))}
                    >
                      <option value="">Select medication from catalog...</option>
                      {formulary.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.medicine_code} — {m.generic_name}{m.brand_name ? ` (${m.brand_name})` : ""}{m.strength ? ` · ${m.strength}` : ""} · {m.dosage_form}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      id="rxi-med"
                      type="number"
                      min="1"
                      className="input"
                      value={itemForm.medicine_id}
                      onChange={(e) => setItemForm((f) => ({ ...f, medicine_id: e.target.value }))}
                    />
                  )}
                </Field>
                <Field label="Dosage" htmlFor="rxi-dosage" required>
                  <input
                    id="rxi-dosage"
                    className="input"
                    placeholder="e.g. 1 tablet or 5 ml"
                    value={itemForm.dosage}
                    onChange={(e) => setItemForm((f) => ({ ...f, dosage: e.target.value }))}
                  />
                </Field>
                <Field label="Frequency" htmlFor="rxi-freq" required>
                  <input
                    id="rxi-freq"
                    className="input"
                    list="rx-freq-options"
                    placeholder="Select or type frequency"
                    value={itemForm.frequency}
                    onChange={(e) => setItemForm((f) => ({ ...f, frequency: e.target.value }))}
                  />
                  <datalist id="rx-freq-options">
                    <option value="Once daily" />
                    <option value="Twice daily" />
                    <option value="Three times daily" />
                    <option value="Every 6 hours" />
                    <option value="As needed" />
                  </datalist>
                </Field>
                <Field label="Route" htmlFor="rxi-route">
                  <input
                    id="rxi-route"
                    className="input"
                    list="rx-route-options"
                    placeholder="e.g. Oral, Topical, Injection"
                    value={itemForm.route}
                    onChange={(e) => setItemForm((f) => ({ ...f, route: e.target.value }))}
                  />
                  <datalist id="rx-route-options">
                    <option value="Oral" />
                    <option value="Topical" />
                    <option value="Injection" />
                    <option value="Intravenous (IV)" />
                    <option value="Intramuscular (IM)" />
                    <option value="Inhalation" />
                  </datalist>
                </Field>
                <Field label="Quantity" htmlFor="rxi-qty" required>
                  <input
                    id="rxi-qty"
                    type="number"
                    min="0.001"
                    step="0.001"
                    className="input"
                    value={itemForm.quantity}
                    onChange={(e) => setItemForm((f) => ({ ...f, quantity: e.target.value }))}
                  />
                </Field>
                <Field label="Duration (days)" htmlFor="rxi-dur">
                  <input
                    id="rxi-dur"
                    type="number"
                    min="1"
                    step="1"
                    className="input"
                    value={itemForm.duration_days}
                    onChange={(e) => setItemForm((f) => ({ ...f, duration_days: e.target.value }))}
                  />
                </Field>
                <div className="full">
                  <Field label="Instructions" htmlFor="rxi-instr">
                    <input
                      id="rxi-instr"
                      className="input"
                      placeholder="e.g. Take after meals"
                      value={itemForm.instructions}
                      onChange={(e) => setItemForm((f) => ({ ...f, instructions: e.target.value }))}
                    />
                  </Field>
                </div>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <button type="submit" className="btn btn-primary btn-sm" disabled={addingItem}>
                  {addingItem && <Spinner small />} Add Item
                </button>
              </div>
            </form>
          )}

          {removeTarget && (
            <ConfirmDialog
              title="Remove Medicine Item?"
              message={`Remove medicine #${removeTarget.medicine_id} (${removeTarget.dosage}) from this draft prescription?`}
              confirmLabel="Remove"
              danger
              busy={actionBusy}
              error={actionError}
              onConfirm={removeItem}
              onCancel={() => setRemoveTarget(null)}
            />
          )}

          {confirmIssue && (
            <ConfirmDialog
              title="Issue Prescription?"
              message={`Issuing ${rx.prescription_number} locks it for pharmacy dispensing. You will not be able to modify items afterward.`}
              confirmLabel="Issue Prescription"
              busy={actionBusy}
              error={actionError}
              onConfirm={issueRx}
              onCancel={() => setConfirmIssue(false)}
            />
          )}

          {cancelOpen && (
            <Modal
              title={`Cancel ${rx.prescription_number}?`}
              subtitle="Audited prescription cancellation"
              size="sm"
              onClose={() => setCancelOpen(false)}
              busy={actionBusy}
              footer={
                <>
                  <button type="button" className="btn btn-light" onClick={() => setCancelOpen(false)} disabled={actionBusy}>Keep Prescription</button>
                  <button type="submit" form="cancel-rx-form" className="btn btn-danger" disabled={actionBusy}>
                    {actionBusy && <Spinner small />} Confirm Cancellation
                  </button>
                </>
              }
            >
              <Alert>{actionError}</Alert>
              <form id="cancel-rx-form" onSubmit={cancelRx} noValidate>
                <Field label="Cancellation reason" htmlFor="rx-cancel-reason" required>
                  <textarea
                    id="rx-cancel-reason"
                    className="textarea"
                    rows={3}
                    placeholder="Provide clinical reason for cancelling this prescription..."
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                  />
                </Field>
              </form>
            </Modal>
          )}
        </>
      )}
    </Modal>
  );
}

export default function PrescriptionsPage() {
  const toast = useToast();
  const [prescriptions, setPrescriptions] = useState([]);
  const [completedVisits, setCompletedVisits] = useState([]);
  const [formulary, setFormulary] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [detailId, setDetailId] = useState(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const qs = buildQuery({ status: statusFilter });
      const [rxList, visits, meds] = await Promise.all([
        fetchAll(`/pharmacy/prescriptions/${qs}`),
        fetchAll("/visits?status=Completed"),
        api("/pharmacy/prescriptions/formulary").catch(() => []),
      ]);
      setPrescriptions(rxList);
      setCompletedVisits(visits);
      setFormulary(Array.isArray(meds) ? meds : []);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return prescriptions.filter((rx) => {
      if (!q) return true;
      return `${rx.prescription_number} ${rx.consultation_id} ${rx.notes || ""}`.toLowerCase().includes(q);
    });
  }, [prescriptions, query]);

  const rows = filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const count = (s) => prescriptions.filter((p) => p.status === s).length;

  return (
    <AppShell
      title="Prescriptions"
      subtitle="Draft, manage, and issue prescriptions for completed consultations"
      actions={
        <>
          <button type="button" className="btn btn-light" onClick={() => { setLoading(true); load(); }} disabled={loading}>
            <i className="bi bi-arrow-clockwise" /> Refresh
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>
            <i className="bi bi-plus-lg" /> New Prescription
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>

      <div className="grid grid-stats">
        <StatCard icon="bi-prescription2" label="Total Prescriptions" value={prescriptions.length} />
        <StatCard icon="bi-pencil-square" label="Drafts" value={count("Draft")} />
        <StatCard icon="bi-send-check" label="Issued" value={count("Issued")} />
        <StatCard icon="bi-check2-circle" label="Completed" value={count("Completed")} tone="success" />
      </div>

      <section className="card">
        <div className="toolbar">
          <div className="input-icon">
            <i className="bi bi-search" aria-hidden="true" />
            <input
              className="input"
              placeholder="Search prescription # or consultation ID"
              aria-label="Search prescriptions"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setPage(1); }}
            />
          </div>
          <select
            className="select"
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
          >
            <option value="">All statuses</option>
            {RX_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>

        {loading ? (
          <LoadingBlock text="Loading prescriptions..." />
        ) : rows.length === 0 ? (
          <EmptyState icon="bi-prescription2" title="No prescriptions found">
            Create a draft prescription for a completed consultation or adjust filters.
          </EmptyState>
        ) : (
          <div className="table-wrap" role="region" aria-label="Prescriptions" tabIndex={0}>
            <table aria-label="Prescriptions">
              <thead>
                <tr>
                  <th scope="col">Prescription #</th>
                  <th scope="col">Consultation</th>
                  <th scope="col">Items</th>
                  <th scope="col">Status</th>
                  <th scope="col">Issued At</th>
                  <th scope="col">Created</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((rx) => (
                  <tr key={rx.id}>
                    <th scope="row" className="cell-strong">{rx.prescription_number}</th>
                    <td>Consultation #{rx.consultation_id}</td>
                    <td>{rx.items.length}</td>
                    <td><StatusBadge value={rx.status} /></td>
                    <td>{formatDateTime(rx.issued_at)}</td>
                    <td>{formatDateTime(rx.created_at)}</td>
                    <td>
                      <IconButton icon="bi-eye" title="Open prescription" onClick={() => setDetailId(rx.id)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!loading && <Pagination page={page} pageSize={PAGE_SIZE} total={filtered.length} onPage={setPage} />}
      </section>

      {createOpen && (
        <CreateRxModal
          completedVisits={completedVisits}
          onClose={() => setCreateOpen(false)}
          onCreated={async (created) => {
            setCreateOpen(false);
            toast.success(`Prescription ${created.prescription_number} draft created.`);
            await load();
            setDetailId(created.id);
          }}
        />
      )}

      {detailId && (
        <RxDetailModal
          prescriptionId={detailId}
          formulary={formulary}
          onClose={() => setDetailId(null)}
          onChanged={load}
        />
      )}
    </AppShell>
  );
}

