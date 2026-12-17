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
  TabPanel,
  Tabs,
} from "../components/ui";
import { ROLES } from "../config";
import { formatCurrency, formatDate, formatDateTime, formatDecimal } from "../lib/format";

function DispenseModal({ initialPrescription = null, onClose, onSaved }) {
  const lockedRx = Boolean(initialPrescription);
  const [prescriptionId, setPrescriptionId] = useState(
    initialPrescription ? String(initialPrescription.id) : "",
  );
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState(() => {
    if (initialPrescription && Array.isArray(initialPrescription.items)) {
      return initialPrescription.items
        .map((it) => {
          const remaining = Math.max(
            0,
            Number(it.remaining_quantity ?? Number(it.quantity) - Number(it.dispensed_quantity || 0)),
          );
          const available = Number(it.available_quantity ?? 0);
          const suggested = remaining > 0 && available > 0 ? Math.min(remaining, available) : 0;
          return {
            prescription_item_id: String(it.id),
            medicine_label: `${it.medicine_name || it.generic_name || `Medicine #${it.medicine_id}`}${it.strength ? ` (${it.strength})` : ""}`,
            dosage_summary: `${it.dosage}${it.route ? ` · ${it.route}` : ""} · ${it.frequency}`,
            unit_of_measure: it.unit_of_measure || "",
            prescribed_qty: Number(it.quantity),
            dispensed_qty: Number(it.dispensed_quantity || 0),
            remaining_qty: remaining,
            available_qty: available,
            include: remaining > 0 && suggested > 0,
            quantity: suggested > 0 ? String(suggested) : "",
          };
        })
        .filter((row) => row.remaining_qty > 0);
    }
    return [{ prescription_item_id: "", quantity: "", include: true }];
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function addRow() {
    setItems((p) => [...p, { prescription_item_id: "", quantity: "", include: true }]);
  }
  function updateRow(idx, key, val) {
    setItems((p) => p.map((r, i) => (i === idx ? { ...r, [key]: val } : r)));
  }
  function removeRow(idx) {
    setItems((p) => p.filter((_, i) => i !== idx));
  }

  async function submit(event) {
    event.preventDefault();
    setError("");
    const rxId = Number(prescriptionId);
    if (!rxId || rxId <= 0) return setError("Enter a valid Prescription ID.");

    const activeRows = lockedRx ? items.filter((r) => r.include) : items;
    if (activeRows.length === 0) {
      return setError("Select at least one medication item with a positive quantity to dispense.");
    }

    const parsedItems = [];
    const seen = new Set();
    for (let i = 0; i < activeRows.length; i += 1) {
      const row = activeRows[i];
      const itemId = Number(row.prescription_item_id);
      const qty = Number(row.quantity);
      if (!itemId || itemId <= 0) return setError(`Row #${i + 1}: enter a valid Prescription Item ID.`);
      if (seen.has(itemId)) return setError(`Duplicate Prescription Item ID #${itemId}.`);
      if (Number.isNaN(qty) || qty <= 0) {
        return setError(`${row.medicine_label || `Row #${i + 1}`}: enter a quantity greater than 0.`);
      }
      if (lockedRx && qty > row.remaining_qty + 1e-9) {
        return setError(
          `${row.medicine_label}: dispense quantity (${qty}) cannot exceed remaining quantity (${formatDecimal(row.remaining_qty)}).`,
        );
      }
      seen.add(itemId);
      parsedItems.push({ prescription_item_id: itemId, quantity: qty.toFixed(3) });
    }

    setBusy(true);
    try {
      const created = await api("/pharmacy/dispensing/", {
        method: "POST",
        body: {
          prescription_id: rxId,
          items: parsedItems,
          notes: notes.trim() || null,
        },
      });
      await onSaved(`Dispensing ${created.dispensing_number} recorded using FEFO stock allocation.`);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={
        lockedRx
          ? `Dispense ${initialPrescription.prescription_number}`
          : "Dispense Prescription"
      }
      subtitle={
        lockedRx
          ? `${initialPrescription.patient_name || "Patient"} (${initialPrescription.patient_business_id || "—"}) · Visit ${initialPrescription.visit_id || "—"} · Prescribed by ${initialPrescription.doctor_name || "Doctor"}`
          : "Allocates usable stock automatically using First-Expired-First-Out (FEFO)."
      }
      size="xl"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="dispense-form" className="btn btn-primary" disabled={busy}>
            {busy && <Spinner small />} Confirm Dispensing
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <form id="dispense-form" onSubmit={submit} noValidate>
        {lockedRx ? (
          <div className="subcard" style={{ marginBottom: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 10 }}>
              <div>
                <strong>Medications to Dispense</strong>
                <p className="cell-sub">
                  Medications and dosages are locked to the doctor&apos;s order. Enter partial or full quantities up to the remaining amount.
                </p>
              </div>
              <StatusBadge value={initialPrescription.fulfillment_status || initialPrescription.status} />
            </div>
            {items.length === 0 ? (
              <p className="cell-sub">All items on this prescription have already been dispensed.</p>
            ) : (
              <div className="table-wrap" role="region" aria-label="Prescription items to dispense" tabIndex={0}>
                <table className="table-compact" aria-label="Prescription items to dispense">
                  <thead>
                    <tr>
                      <th scope="col">Include</th>
                      <th scope="col">Medication</th>
                      <th scope="col">Prescribed</th>
                      <th scope="col">Dispensed</th>
                      <th scope="col">Remaining</th>
                      <th scope="col">Available Stock</th>
                      <th scope="col">Dispense Qty</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((row, idx) => (
                      <tr key={row.prescription_item_id}>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`Include ${row.medicine_label}`}
                            checked={Boolean(row.include)}
                            onChange={(e) => updateRow(idx, "include", e.target.checked)}
                          />
                        </td>
                        <th scope="row">
                          <span className="cell-strong">{row.medicine_label}</span>
                          <span className="cell-sub">{row.dosage_summary}</span>
                        </th>
                        <td>{formatDecimal(row.prescribed_qty)} {row.unit_of_measure}</td>
                        <td>{formatDecimal(row.dispensed_qty)}</td>
                        <td className="cell-strong">{formatDecimal(row.remaining_qty)}</td>
                        <td>
                          <span className={row.available_qty < row.remaining_qty ? "badge badge-warning" : "badge badge-success"}>
                            {formatDecimal(row.available_qty)} {row.unit_of_measure}
                          </span>
                        </td>
                        <td>
                          <input
                            type="number"
                            min="0.001"
                            max={row.remaining_qty}
                            step="0.001"
                            className="input"
                            style={{ maxWidth: 130 }}
                            aria-label={`Dispense quantity for ${row.medicine_label}`}
                            disabled={!row.include}
                            value={row.quantity}
                            onChange={(e) => updateRow(idx, "quantity", e.target.value)}
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          <>
            <Field label="Prescription ID" htmlFor="dsp-rx-id" required>
              <input id="dsp-rx-id" type="number" min="1" className="input" value={prescriptionId} onChange={(e) => setPrescriptionId(e.target.value)} />
            </Field>

            <div className="subcard" style={{ marginBottom: 14 }}>
              <div className="card-head" style={{ marginBottom: 8 }}>
                <strong>Items to Dispense</strong>
                <button type="button" className="btn btn-light btn-sm" onClick={addRow}>
                  <i className="bi bi-plus-lg" /> Add row
                </button>
              </div>
              {items.map((row, idx) => (
                <div key={idx} style={{ display: "grid", gridTemplateColumns: "1fr 1fr auto", gap: 8, marginBottom: 8, alignItems: "center" }}>
                  <input
                    type="number"
                    min="1"
                    className="input"
                    placeholder="Prescription Item ID"
                    aria-label={`Row ${idx + 1} prescription item ID`}
                    value={row.prescription_item_id}
                    onChange={(e) => updateRow(idx, "prescription_item_id", e.target.value)}
                  />
                  <input
                    type="number"
                    min="0.001"
                    step="0.001"
                    className="input"
                    placeholder="Quantity"
                    aria-label={`Row ${idx + 1} quantity`}
                    value={row.quantity}
                    onChange={(e) => updateRow(idx, "quantity", e.target.value)}
                  />
                  {items.length > 1 && (
                    <IconButton icon="bi-trash" tone="danger" title="Remove row" onClick={() => removeRow(idx)} />
                  )}
                </div>
              ))}
            </div>
          </>
        )}

        <Field label="Dispensing Notes (optional)" htmlFor="dsp-notes">
          <textarea id="dsp-notes" className="textarea" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}

function AdjustBatchModal({ batch, medicineLabel, onClose, onSaved }) {
  const [delta, setDelta] = useState("");
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    const val = Number(delta);
    if (delta.trim() === "" || Number.isNaN(val) || val === 0) {
      return setError("Enter a non-zero quantity change (positive to add, negative to deduct).");
    }
    if (notes.trim().length < 3) return setError("Adjustment reason must be at least 3 characters.");

    setBusy(true);
    try {
      await api(`/pharmacy/stock/batches/${batch.id}/adjustments`, {
        method: "POST",
        body: {
          quantity_change: val.toFixed(3),
          reference_number: reference.trim() || null,
          notes: notes.trim(),
        },
      });
      await onSaved(`Batch ${batch.batch_number} stock adjusted.`);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Adjust Batch ${batch.batch_number}`}
      subtitle={`${medicineLabel} · Available: ${formatDecimal(batch.available_quantity)}`}
      size="sm"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="adjust-batch-form" className="btn btn-primary" disabled={busy}>
            {busy && <Spinner small />} Apply Adjustment
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <form id="adjust-batch-form" onSubmit={submit} noValidate>
        <Field label="Quantity change" htmlFor="adj-qty" required hint="Use negative numbers (e.g. -5) for wastage or correction.">
          <input id="adj-qty" type="number" step="0.001" className="input" value={delta} onChange={(e) => setDelta(e.target.value)} />
        </Field>
        <Field label="Reference number (optional)" htmlFor="adj-ref">
          <input id="adj-ref" className="input" value={reference} onChange={(e) => setReference(e.target.value)} />
        </Field>
        <Field label="Reason / notes" htmlFor="adj-notes" required>
          <textarea id="adj-notes" className="textarea" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}

function CreatePOModal({ suppliers, medicines, onClose, onSaved }) {
  const activeSuppliers = suppliers.filter((s) => s.is_active);
  const activeMedicines = medicines.filter((m) => m.is_active);
  const [supplierId, setSupplierId] = useState("");
  const [expectedDate, setExpectedDate] = useState("");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState([{ medicine_id: "", quantity_ordered: "", unit_cost: "" }]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function addRow() {
    setItems((p) => [...p, { medicine_id: "", quantity_ordered: "", unit_cost: "" }]);
  }
  function updateRow(idx, key, val) {
    setItems((p) => p.map((r, i) => (i === idx ? { ...r, [key]: val } : r)));
  }
  function removeRow(idx) {
    setItems((p) => p.filter((_, i) => i !== idx));
  }

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (!Number(supplierId)) return setError("Please select an active supplier.");
    if (items.length === 0) return setError("Add at least one medicine to order.");

    const parsed = [];
    const seen = new Set();
    for (let i = 0; i < items.length; i += 1) {
      const mId = Number(items[i].medicine_id);
      const qty = Number(items[i].quantity_ordered);
      const cost = Number(items[i].unit_cost);
      if (!mId) return setError(`Row #${i + 1}: select a medicine.`);
      if (seen.has(mId)) return setError(`Row #${i + 1}: duplicate medicine in order.`);
      if (Number.isNaN(qty) || qty <= 0) return setError(`Row #${i + 1}: quantity must be greater than 0.`);
      if (Number.isNaN(cost) || cost < 0) return setError(`Row #${i + 1}: unit cost must be 0 or greater.`);
      seen.add(mId);
      parsed.push({ medicine_id: mId, quantity_ordered: qty.toFixed(3), unit_cost: cost.toFixed(2) });
    }

    setBusy(true);
    try {
      const po = await api("/pharmacy/stock/purchase-orders", {
        method: "POST",
        body: {
          supplier_id: Number(supplierId),
          expected_delivery_date: expectedDate || null,
          notes: notes.trim() || null,
          items: parsed,
        },
      });
      await onSaved(`Purchase order ${po.order_number} created as Draft.`);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Create Purchase Order"
      size="lg"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="create-po-form" className="btn btn-primary" disabled={busy}>
            {busy && <Spinner small />} Create Draft PO
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <form id="create-po-form" onSubmit={submit} noValidate>
        <div className="form-grid">
          <Field label="Supplier" htmlFor="po-sup" required>
            <select id="po-sup" className="select" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">Select supplier</option>
              {activeSuppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Expected delivery date" htmlFor="po-date">
            <input id="po-date" type="date" className="input" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} />
          </Field>
        </div>

        <div className="subcard" style={{ marginBottom: 14 }}>
          <div className="card-head" style={{ marginBottom: 8 }}>
            <strong>Order Items</strong>
            <button type="button" className="btn btn-light btn-sm" onClick={addRow}><i className="bi bi-plus-lg" /> Add line</button>
          </div>
          {items.map((row, idx) => (
            <div key={idx} style={{ display: "grid", gridTemplateColumns: "2fr 1fr 1fr auto", gap: 8, marginBottom: 8, alignItems: "center" }}>
              <select className="select" value={row.medicine_id} onChange={(e) => updateRow(idx, "medicine_id", e.target.value)}>
                <option value="">Select medicine</option>
                {activeMedicines.map((m) => (
                  <option key={m.id} value={m.id}>{m.medicine_code} — {m.generic_name} {m.strength || ""}</option>
                ))}
              </select>
              <input type="number" min="0.001" step="0.001" className="input" placeholder="Qty" value={row.quantity_ordered} onChange={(e) => updateRow(idx, "quantity_ordered", e.target.value)} />
              <input type="number" min="0" step="0.01" className="input" placeholder="Unit cost" value={row.unit_cost} onChange={(e) => updateRow(idx, "unit_cost", e.target.value)} />
              {items.length > 1 && <IconButton icon="bi-trash" tone="danger" title="Remove" onClick={() => removeRow(idx)} />}
            </div>
          ))}
        </div>

        <Field label="Notes" htmlFor="po-notes">
          <textarea id="po-notes" className="textarea" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}

function ReceivePOItemModal({ po, item, medicineLabel, onClose, onSaved }) {
  const remaining = Number(item.quantity_ordered) - Number(item.quantity_received);
  const [batchNumber, setBatchNumber] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [qty, setQty] = useState(String(remaining));
  const [cost, setCost] = useState(String(item.unit_cost));
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (!batchNumber.trim()) return setError("Batch number is required.");
    if (!expiryDate) return setError("Expiry date is required.");
    const q = Number(qty);
    if (Number.isNaN(q) || q <= 0 || q > remaining) return setError(`Enter a received quantity between 0 and ${remaining}.`);
    const c = cost.trim() === "" ? null : Number(cost);
    if (c !== null && (Number.isNaN(c) || c < 0)) return setError("Purchase cost must be 0 or greater.");

    setBusy(true);
    try {
      await api(`/pharmacy/stock/purchase-orders/${po.id}/items/${item.id}/receive`, {
        method: "POST",
        body: {
          batch_number: batchNumber.trim(),
          expiry_date: expiryDate,
          received_quantity: q.toFixed(3),
          purchase_cost: c !== null ? c.toFixed(2) : null,
          notes: notes.trim() || null,
        },
      });
      await onSaved(`Received ${q} into batch ${batchNumber.trim()}.`);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Receive Stock — ${po.order_number}`}
      subtitle={`${medicineLabel} · Remaining: ${formatDecimal(remaining)}`}
      size="md"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="receive-po-form" className="btn btn-primary" disabled={busy}>
            {busy && <Spinner small />} Receive Stock
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <form id="receive-po-form" onSubmit={submit} noValidate>
        <div className="form-grid">
          <Field label="Batch number" htmlFor="rec-batch" required>
            <input id="rec-batch" className="input" value={batchNumber} onChange={(e) => setBatchNumber(e.target.value)} />
          </Field>
          <Field label="Expiry date" htmlFor="rec-exp" required hint="Must be in the future.">
            <input id="rec-exp" type="date" className="input" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
          </Field>
          <Field label="Received quantity" htmlFor="rec-qty" required>
            <input id="rec-qty" type="number" min="0.001" step="0.001" className="input" value={qty} onChange={(e) => setQty(e.target.value)} />
          </Field>
          <Field label="Purchase cost (PKR)" htmlFor="rec-cost">
            <input id="rec-cost" type="number" min="0" step="0.01" className="input" value={cost} onChange={(e) => setCost(e.target.value)} />
          </Field>
          <div className="full">
            <Field label="Receipt notes" htmlFor="rec-notes">
              <input id="rec-notes" className="input" value={notes} onChange={(e) => setNotes(e.target.value)} />
            </Field>
          </div>
        </div>
      </form>
    </Modal>
  );
}

export function MedicineModal({ medicine, categories = [], onClose, onSaved }) {
  const editing = Boolean(medicine);
  const [f, setF] = useState({
    medicine_code: medicine?.medicine_code || "",
    generic_name: medicine?.generic_name || "",
    brand_name: medicine?.brand_name || "",
    category_id: medicine?.category_id ? String(medicine.category_id) : "",
    strength: medicine?.strength || "",
    dosage_form: medicine?.dosage_form || "",
    manufacturer: medicine?.manufacturer || "",
    unit_of_measure: medicine?.unit_of_measure || "",
    selling_price: medicine ? String(medicine.selling_price) : "0.00",
    reorder_level: medicine ? String(medicine.reorder_level) : "10",
    requires_prescription: medicine ? medicine.requires_prescription : true,
    is_active: medicine ? medicine.is_active : true,
  });
  const [activeCategories, setActiveCategories] = useState([]);
  const [categoriesLoading, setCategoriesLoading] = useState(true);
  const [categoriesError, setCategoriesError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));

  const loadActiveCategories = useCallback(async () => {
    setCategoriesLoading(true);
    setCategoriesError("");
    try {
      const data = await api("/pharmacy/medicines/categories");
      setActiveCategories(Array.isArray(data) ? data.filter((c) => c.is_active !== false) : []);
    } catch (e) {
      if (!e.redirecting) {
        setCategoriesError(e.message || "Unable to load medicine categories.");
      }
    } finally {
      setCategoriesLoading(false);
    }
  }, []);

  useEffect(() => {
    loadActiveCategories();
  }, [loadActiveCategories]);

  const selectableCategories = useMemo(() => {
    const list = [...activeCategories];
    const currentCatId = medicine?.category_id ? Number(medicine.category_id) : null;
    if (currentCatId && !list.some((c) => c.id === currentCatId)) {
      const fallback = categories.find((c) => c.id === currentCatId);
      if (fallback) {
        list.push(fallback);
      } else if (medicine?.category_name) {
        list.push({ id: currentCatId, name: medicine.category_name, is_active: false });
      }
    }
    return list;
  }, [activeCategories, categories, medicine]);

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (f.medicine_code.trim().length < 2) return setError("Medicine code must be at least 2 characters.");
    if (f.generic_name.trim().length < 2) return setError("Generic name must be at least 2 characters.");
    if (!Number(f.category_id)) return setError("Select a category.");
    if (f.dosage_form.trim().length < 2) return setError("Dosage form is required.");
    if (!f.unit_of_measure.trim()) return setError("Unit of measure is required.");
    const price = Number(f.selling_price);
    const reorder = Number(f.reorder_level);
    if (Number.isNaN(price) || price < 0) return setError("Selling price must be 0 or greater.");
    if (Number.isNaN(reorder) || reorder < 0 || !Number.isInteger(reorder)) return setError("Reorder level must be a non-negative integer.");

    setBusy(true);
    try {
      const payload = {
        medicine_code: f.medicine_code.trim(),
        generic_name: f.generic_name.trim(),
        brand_name: f.brand_name.trim() || null,
        category_id: Number(f.category_id),
        strength: f.strength.trim() || null,
        dosage_form: f.dosage_form.trim(),
        manufacturer: f.manufacturer.trim() || null,
        unit_of_measure: f.unit_of_measure.trim(),
        selling_price: price.toFixed(2),
        reorder_level: reorder,
        requires_prescription: f.requires_prescription,
      };
      if (editing) {
        payload.is_active = f.is_active;
        await api(`/pharmacy/medicines/${medicine.id}`, { method: "PATCH", body: payload });
      } else {
        await api("/pharmacy/medicines", { method: "POST", body: payload });
      }
      await onSaved(editing ? "Medicine updated." : "Medicine added.");
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={editing ? `Edit ${medicine.medicine_code}` : "Add Medicine"}
      size="lg"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Cancel</button>
          <button
            type="submit"
            form="med-form"
            className="btn btn-primary"
            disabled={busy || categoriesLoading || (selectableCategories.length === 0 && !categoriesError)}
          >
            {busy && <Spinner small />} Save Medicine
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      {categoriesError && (
        <Alert>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span>Failed to load categories: {categoriesError}</span>
            <button type="button" className="btn btn-light btn-sm" onClick={loadActiveCategories}>
              Retry
            </button>
          </div>
        </Alert>
      )}
      {!categoriesLoading && !categoriesError && selectableCategories.length === 0 && (
        <Alert type="warning">
          No active medicine categories are available. Please add or activate a category in Medicine Categories before registering a medicine.
        </Alert>
      )}
      <form id="med-form" onSubmit={submit} noValidate>
        <div className="form-grid">
          <Field label="Medicine code" htmlFor="m-code" required><input id="m-code" className="input" value={f.medicine_code} onChange={set("medicine_code")} /></Field>
          <Field label="Generic name" htmlFor="m-gen" required><input id="m-gen" className="input" value={f.generic_name} onChange={set("generic_name")} /></Field>
          <Field label="Brand name" htmlFor="m-brand"><input id="m-brand" className="input" value={f.brand_name} onChange={set("brand_name")} /></Field>
          <Field
            label="Category"
            htmlFor="m-cat"
            required
            hint={categoriesLoading ? "Loading categories from pharmacy catalog..." : undefined}
          >
            <select
              id="m-cat"
              className="select"
              value={f.category_id}
              onChange={set("category_id")}
              disabled={categoriesLoading || selectableCategories.length === 0}
            >
              <option value="">
                {categoriesLoading
                  ? "Loading categories..."
                  : selectableCategories.length === 0
                    ? "No categories available"
                    : "Select category"}
              </option>
              {selectableCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}{c.is_active === false ? " (Inactive)" : ""}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Strength" htmlFor="m-str"><input id="m-str" className="input" placeholder="e.g. 500mg" value={f.strength} onChange={set("strength")} /></Field>
          <Field label="Dosage form" htmlFor="m-form" required><input id="m-form" className="input" placeholder="e.g. Tablet, Syrup" value={f.dosage_form} onChange={set("dosage_form")} /></Field>
          <Field label="Unit of measure" htmlFor="m-uom" required><input id="m-uom" className="input" placeholder="e.g. Tablet, Bottle" value={f.unit_of_measure} onChange={set("unit_of_measure")} /></Field>
          <Field label="Manufacturer" htmlFor="m-mfg"><input id="m-mfg" className="input" value={f.manufacturer} onChange={set("manufacturer")} /></Field>
          <Field label="Selling price (PKR)" htmlFor="m-price"><input id="m-price" type="number" min="0" step="0.01" className="input" value={f.selling_price} onChange={set("selling_price")} /></Field>
          <Field label="Reorder level" htmlFor="m-reorder"><input id="m-reorder" type="number" min="0" step="1" className="input" value={f.reorder_level} onChange={set("reorder_level")} /></Field>
          <Field label="Requires prescription" htmlFor="m-rx">
            <select id="m-rx" className="select" value={String(f.requires_prescription)} onChange={(e) => setF((s) => ({ ...s, requires_prescription: e.target.value === "true" }))}>
              <option value="true">Yes</option>
              <option value="false">No (OTC)</option>
            </select>
          </Field>
          {editing && (
            <Field label="Status" htmlFor="m-active">
              <select id="m-active" className="select" value={String(f.is_active)} onChange={(e) => setF((s) => ({ ...s, is_active: e.target.value === "true" }))}>
                <option value="true">Active</option>
                <option value="false">Inactive</option>
              </select>
            </Field>
          )}
        </div>
      </form>
    </Modal>
  );
}

function SupplierModal({ supplier, onClose, onSaved }) {
  const editing = Boolean(supplier);
  const [f, setF] = useState({
    name: supplier?.name || "",
    contact_person: supplier?.contact_person || "",
    phone: supplier?.phone || "",
    email: supplier?.email || "",
    address: supplier?.address || "",
    is_active: supplier ? supplier.is_active : true,
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }));

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (f.name.trim().length < 2) return setError("Supplier name must be at least 2 characters.");
    setBusy(true);
    try {
      const payload = {
        name: f.name.trim(),
        contact_person: f.contact_person.trim() || null,
        phone: f.phone.trim() || null,
        email: f.email.trim() || null,
        address: f.address.trim() || null,
      };
      if (editing) {
        payload.is_active = f.is_active;
        await api(`/pharmacy/stock/suppliers/${supplier.id}`, { method: "PATCH", body: payload });
      } else {
        await api("/pharmacy/stock/suppliers", { method: "POST", body: payload });
      }
      await onSaved(editing ? "Supplier updated." : "Supplier created.");
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={editing ? `Edit ${supplier.name}` : "Add Supplier"}
      size="md"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="sup-form" className="btn btn-primary" disabled={busy}>
            {busy && <Spinner small />} Save Supplier
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <form id="sup-form" onSubmit={submit} noValidate>
        <div className="form-grid">
          <Field label="Supplier name" htmlFor="sup-name" required><input id="sup-name" className="input" value={f.name} onChange={set("name")} /></Field>
          <Field label="Contact person" htmlFor="sup-contact"><input id="sup-contact" className="input" value={f.contact_person} onChange={set("contact_person")} /></Field>
          <Field label="Phone" htmlFor="sup-phone"><input id="sup-phone" className="input" value={f.phone} onChange={set("phone")} /></Field>
          <Field label="Email" htmlFor="sup-email"><input id="sup-email" type="email" className="input" value={f.email} onChange={set("email")} /></Field>
          <div className="full"><Field label="Address" htmlFor="sup-addr"><input id="sup-addr" className="input" value={f.address} onChange={set("address")} /></Field></div>
          {editing && (
            <Field label="Status" htmlFor="sup-active">
              <select id="sup-active" className="select" value={String(f.is_active)} onChange={(e) => setF((s) => ({ ...s, is_active: e.target.value === "true" }))}>
                <option value="true">Active</option>
                <option value="false">Inactive</option>
              </select>
            </Field>
          )}
        </div>
      </form>
    </Modal>
  );
}

export function CategoryModal({ category, onClose, onSaved }) {
  const editing = Boolean(category);
  const [name, setName] = useState(category?.name || "");
  const [description, setDescription] = useState(category?.description || "");
  const [isActive, setIsActive] = useState(category ? category.is_active : true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    const trimmedName = name.trim();
    if (trimmedName.length < 2) return setError("Category name must be at least 2 characters.");
    setBusy(true);
    try {
      const payload = { name: trimmedName, description: description.trim() || null };
      if (editing) {
        payload.is_active = isActive;
        await api(`/pharmacy/medicines/categories/${category.id}`, { method: "PUT", body: payload });
      } else {
        await api("/pharmacy/medicines/categories", { method: "POST", body: payload });
      }
      await onSaved(editing ? `Category "${trimmedName}" updated.` : `Category "${trimmedName}" created.`);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title={editing ? `Edit Category ${category.name}` : "Add Medicine Category"}
      size="sm"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="cat-form" className="btn btn-primary" disabled={busy}>
            {busy && <Spinner small />} Save
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <form id="cat-form" onSubmit={submit} noValidate>
        <Field label="Category name" htmlFor="cat-name" required><input id="cat-name" className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
        <Field label="Description" htmlFor="cat-desc"><textarea id="cat-desc" className="textarea" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
        {editing && (
          <Field label="Status" htmlFor="cat-active">
            <select id="cat-active" className="select" value={String(isActive)} onChange={(e) => setIsActive(e.target.value === "true")}>
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </select>
          </Field>
        )}
      </form>
    </Modal>
  );
}

export default function PharmacyPage() {
  const { user } = useAuth();
  const toast = useToast();
  const isPharmacyAssistant = user.role === ROLES.PHARMACY;

  const [tab, setTab] = useState("dispensing");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [queue, setQueue] = useState([]);
  const [rxQueue, setRxQueue] = useState([]);
  const [rxStatusFilter, setRxStatusFilter] = useState("active");
  const [dispensings, setDispensings] = useState([]);
  const [balances, setBalances] = useState([]);
  const [batches, setBatches] = useState([]);
  const [purchaseOrders, setPurchaseOrders] = useState([]);
  const [medicines, setMedicines] = useState([]);
  const [categories, setCategories] = useState([]);
  const [suppliers, setSuppliers] = useState([]);

  const [stockFilter, setStockFilter] = useState("all"); // all | low | near_expiry
  const [batchMedFilter, setBatchMedFilter] = useState("");
  const [includeExpired, setIncludeExpired] = useState(false);

  // Medicines & Category management filters
  const [medSearch, setMedSearch] = useState("");
  const [medCategoryFilter, setMedCategoryFilter] = useState("");
  const [medStatusFilter, setMedStatusFilter] = useState("all");
  const [catSearch, setCatSearch] = useState("");
  const [catStatusFilter, setCatStatusFilter] = useState("all");

  const [dispenseOpen, setDispenseOpen] = useState(false);
  const [dispenseTargetRx, setDispenseTargetRx] = useState(null);
  const [dispenseDetail, setDispenseDetail] = useState(null);
  const [visitMove, setVisitMove] = useState(null); // { visit, target }
  const [moveBusy, setMoveBusy] = useState(false);
  const [adjustBatch, setAdjustBatch] = useState(null);
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [orderPoConfirm, setOrderPoConfirm] = useState(null);
  const [receiveTarget, setReceiveTarget] = useState(null); // { po, item }
  const [medModal, setMedModal] = useState({ open: false, med: null });
  const [supModal, setSupModal] = useState({ open: false, sup: null });
  const [catModal, setCatModal] = useState({ open: false, cat: null });
  const [catStatusToggle, setCatStatusToggle] = useState(null); // { category, nextActive }
  const [catToggleBusy, setCatToggleBusy] = useState(false);
  const [catToggleError, setCatToggleError] = useState("");

  const loadAll = useCallback(async () => {
    setError("");
    setLoading(true);
    try {
      const batchQs = buildQuery({
        medicine_id: batchMedFilter,
        include_expired: includeExpired ? "true" : "",
      });
      const [q, rxList, dsp, bal, bat, pos, meds, cats, sups] = await Promise.all([
        api("/patients/visits/queue").catch(() => []),
        fetchAll("/pharmacy/dispensing/queue?status=all").catch(() => []),
        fetchAll("/pharmacy/dispensing/"),
        api("/pharmacy/stock/balances?near_expiry_days=30"),
        api(`/pharmacy/stock/batches${batchQs}`),
        api("/pharmacy/stock/purchase-orders"),
        api("/pharmacy/medicines?include_inactive=true"),
        api("/pharmacy/medicines/categories?include_inactive=true"),
        api("/pharmacy/stock/suppliers?include_inactive=true"),
      ]);
      setQueue(Array.isArray(q) ? q.filter((v) => v.status === "Pharmacy") : []);
      setRxQueue(Array.isArray(rxList) ? rxList : []);
      setDispensings(dsp);
      setBalances(Array.isArray(bal) ? bal : []);
      setBatches(Array.isArray(bat) ? bat : []);
      setPurchaseOrders(Array.isArray(pos) ? pos : []);
      setMedicines(Array.isArray(meds) ? meds : []);
      setCategories(Array.isArray(cats) ? cats : []);
      setSuppliers(Array.isArray(sups) ? sups : []);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [batchMedFilter, includeExpired]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const medById = useMemo(() => new Map(medicines.map((m) => [m.id, m])), [medicines]);
  const catById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const supById = useMemo(() => new Map(suppliers.map((s) => [s.id, s])), [suppliers]);

  const medCountByCatId = useMemo(() => {
    const counts = new Map();
    for (const m of medicines) {
      counts.set(m.category_id, (counts.get(m.category_id) || 0) + 1);
    }
    return counts;
  }, [medicines]);

  const resolveCategoryName = useCallback(
    (med) => med.category_name || catById.get(med.category_id)?.name || `#${med.category_id}`,
    [catById],
  );

  const filteredMedicines = useMemo(() => {
    const q = medSearch.trim().toLowerCase();
    return medicines.filter((m) => {
      if (medCategoryFilter && String(m.category_id) !== String(medCategoryFilter)) {
        return false;
      }
      if (medStatusFilter === "active" && !m.is_active) return false;
      if (medStatusFilter === "inactive" && m.is_active) return false;
      if (!q) return true;
      const categoryLabel = resolveCategoryName(m);
      return `${m.medicine_code} ${m.generic_name} ${m.brand_name || ""} ${m.strength || ""} ${categoryLabel}`
        .toLowerCase()
        .includes(q);
    });
  }, [medicines, medCategoryFilter, medStatusFilter, medSearch, resolveCategoryName]);

  const filteredCategories = useMemo(() => {
    const q = catSearch.trim().toLowerCase();
    return categories.filter((c) => {
      if (catStatusFilter === "active" && !c.is_active) return false;
      if (catStatusFilter === "inactive" && c.is_active) return false;
      if (!q) return true;
      return `${c.name} ${c.description || ""}`.toLowerCase().includes(q);
    });
  }, [categories, catSearch, catStatusFilter]);

  async function confirmCategoryStatusChange() {
    if (!catStatusToggle) return;
    const { category, nextActive } = catStatusToggle;
    setCatToggleBusy(true);
    setCatToggleError("");
    try {
      if (!nextActive) {
        await api(`/pharmacy/medicines/categories/${category.id}`, { method: "DELETE" });
        toast.success(`Category "${category.name}" deactivated.`);
      } else {
        await api(`/pharmacy/medicines/categories/${category.id}`, {
          method: "PUT",
          body: { is_active: true },
        });
        toast.success(`Category "${category.name}" activated.`);
      }
      setCatStatusToggle(null);
      await loadAll();
    } catch (e) {
      if (!e.redirecting) setCatToggleError(e.message || "Unable to update category status.");
    } finally {
      setCatToggleBusy(false);
    }
  }

  const medLabel = (id) => {
    const m = medById.get(id);
    return m ? `${m.medicine_code} — ${m.generic_name}${m.strength ? ` (${m.strength})` : ""}` : `Medicine #${id}`;
  };

  const filteredBalances = useMemo(() => {
    if (stockFilter === "low") return balances.filter((b) => b.is_low_stock);
    if (stockFilter === "near_expiry") return balances.filter((b) => Number(b.near_expiry_stock) > 0);
    return balances;
  }, [balances, stockFilter]);

  async function moveVisit() {
    if (!visitMove) return;
    setMoveBusy(true);
    try {
      await api(`/patients/visits/${encodeURIComponent(visitMove.visit.visit_id)}/status`, {
        method: "PATCH",
        body: { status: visitMove.target, reason: `Pharmacy handoff to ${visitMove.target}` },
      });
      toast.success(`Visit ${visitMove.visit.visit_id} moved to ${visitMove.target}.`);
      setVisitMove(null);
      await loadAll();
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setMoveBusy(false);
    }
  }

  async function markPoOrdered() {
    if (!orderPoConfirm) return;
    setMoveBusy(true);
    try {
      await api(`/pharmacy/stock/purchase-orders/${orderPoConfirm.id}/order`, { method: "POST" });
      toast.success(`Purchase order ${orderPoConfirm.order_number} marked Ordered.`);
      setOrderPoConfirm(null);
      await loadAll();
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setMoveBusy(false);
    }
  }

  const lowStockCount = balances.filter((b) => b.is_low_stock).length;
  const nearExpiryCount = balances.filter((b) => Number(b.near_expiry_stock) > 0).length;
  const activeRxCount = rxQueue.filter((rx) => ["Issued", "Partially Dispensed"].includes(rx.status)).length;
  const filteredRxQueue = useMemo(() => {
    if (rxStatusFilter === "active") {
      return rxQueue.filter((rx) => ["Issued", "Partially Dispensed"].includes(rx.status));
    }
    if (rxStatusFilter === "all") return rxQueue;
    return rxQueue.filter((rx) => (rx.fulfillment_status || rx.status) === rxStatusFilter);
  }, [rxQueue, rxStatusFilter]);

  return (
    <AppShell
      title="Pharmacy Management"
      subtitle="Dispensing, FEFO stock batches, purchase orders, medicines, and suppliers"
      actions={
        <>
          <button type="button" className="btn btn-light" onClick={loadAll} disabled={loading}>
            <i className="bi bi-arrow-clockwise" /> Refresh
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setDispenseTargetRx(null);
              setDispenseOpen(true);
            }}
          >
            <i className="bi bi-capsule" /> Dispense Prescription
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>

      <div className="grid grid-stats">
        <StatCard icon="bi-prescription2" label="Pending Prescriptions" value={activeRxCount} tone={activeRxCount > 0 ? "warning" : undefined} />
        <StatCard icon="bi-people" label="Pharmacy Visit Queue" value={queue.length} />
        <StatCard icon="bi-capsule" label="Dispensing Records" value={dispensings.length} />
        <StatCard icon="bi-exclamation-triangle" label="Low Stock / Near Expiry" value={`${lowStockCount} / ${nearExpiryCount}`} tone={lowStockCount > 0 ? "danger" : nearExpiryCount > 0 ? "warning" : "success"} />
      </div>

      <Tabs
        active={tab}
        onChange={setTab}
        idPrefix="pharmacy"
        tabs={[
          { key: "dispensing", label: "Queue & Dispensing", icon: "bi-capsule", badge: activeRxCount || queue.length },
          { key: "stock", label: "Stock & Batches", icon: "bi-box-seam", badge: balances.length },
          { key: "po", label: "Purchase Orders", icon: "bi-receipt", badge: purchaseOrders.length },
          { key: "medicines", label: "Medicines", icon: "bi-journal-medical", badge: medicines.length },
          { key: "categories", label: "Medicine Categories", icon: "bi-tags", badge: categories.length },
          { key: "suppliers", label: "Suppliers", icon: "bi-truck", badge: suppliers.length },
        ]}
      />

      {loading ? (
        <LoadingBlock text="Loading pharmacy workspace..." />
      ) : (
        <TabPanel prefix="pharmacy" tabKey={tab}>
          {tab === "dispensing" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
              <section className="card">
                <div className="card-head">
                  <div>
                    <h2>Doctor Prescription Queue</h2>
                    <p>Submitted prescriptions ready for partial or full FEFO dispensing.</p>
                  </div>
                  <select
                    className="select"
                    aria-label="Filter prescription queue"
                    value={rxStatusFilter}
                    onChange={(e) => setRxStatusFilter(e.target.value)}
                  >
                    <option value="active">Pending &amp; Partially Dispensed</option>
                    <option value="Pending">Pending only</option>
                    <option value="Partially Dispensed">Partially Dispensed only</option>
                    <option value="Dispensed">Dispensed</option>
                    <option value="Cancelled">Cancelled</option>
                    <option value="all">All prescriptions</option>
                  </select>
                </div>
                {filteredRxQueue.length === 0 ? (
                  <EmptyState icon="bi-prescription2" title="No prescriptions in queue">
                    Medications prescribed by doctors during consultations appear here automatically.
                  </EmptyState>
                ) : (
                  <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                    {filteredRxQueue.map((rx) => {
                      const canDispense = ["Issued", "Partially Dispensed"].includes(rx.status);
                      const fulfillment = rx.fulfillment_status || rx.status;
                      return (
                        <div key={rx.id} className="subcard">
                          <div className="card-head" style={{ marginBottom: 10 }}>
                            <div>
                              <strong>{rx.prescription_number}</strong>
                              {" · "}
                              <span>{rx.patient_name || "Patient"}</span>
                              {rx.patient_business_id ? ` (${rx.patient_business_id})` : ""}
                              <span className="cell-sub">
                                Visit: <strong>{rx.visit_id || "—"}</strong>
                                {" · "}Prescribing Doctor: <strong>{rx.doctor_name || "—"}</strong>
                                {" · "}Issued: {formatDateTime(rx.issued_at || rx.created_at)}
                              </span>
                            </div>
                            <div className="row-actions">
                              {rx.visit_priority === "Emergency" && <StatusBadge value="Emergency" />}
                              <StatusBadge value={fulfillment} />
                              {canDispense && (
                                <button
                                  type="button"
                                  className="btn btn-primary btn-sm"
                                  onClick={() => {
                                    setDispenseTargetRx(rx);
                                    setDispenseOpen(true);
                                  }}
                                >
                                  <i className="bi bi-capsule" /> Dispense
                                </button>
                              )}
                            </div>
                          </div>
                          {rx.notes && (
                            <p className="cell-sub" style={{ marginBottom: 8 }}>
                              <strong>Prescription Notes:</strong> {rx.notes}
                            </p>
                          )}
                          <div className="table-wrap" role="region" aria-label={`Medications for ${rx.prescription_number}`} tabIndex={0}>
                            <table className="table-compact" aria-label={`Medications for ${rx.prescription_number}`}>
                              <thead>
                                <tr>
                                  <th scope="col">Medication</th>
                                  <th scope="col">Strength</th>
                                  <th scope="col">Dosage</th>
                                  <th scope="col">Route</th>
                                  <th scope="col">Frequency</th>
                                  <th scope="col">Duration</th>
                                  <th scope="col">Prescribed</th>
                                  <th scope="col">Dispensed</th>
                                  <th scope="col">Remaining</th>
                                  <th scope="col">Available Stock</th>
                                  <th scope="col">Instructions</th>
                                </tr>
                              </thead>
                              <tbody>
                                {(rx.items || []).map((item) => {
                                  const rem = Number(
                                    item.remaining_quantity ?? Number(item.quantity) - Number(item.dispensed_quantity || 0),
                                  );
                                  const avail = Number(item.available_quantity ?? 0);
                                  return (
                                    <tr key={item.id}>
                                      <th scope="row" className="cell-strong">
                                        {item.medicine_name || item.generic_name || medLabel(item.medicine_id)}
                                      </th>
                                      <td>{item.strength || "—"}</td>
                                      <td>{item.dosage}</td>
                                      <td>{item.route || "—"}</td>
                                      <td>{item.frequency}</td>
                                      <td>{item.duration_days ? `${item.duration_days} days` : "—"}</td>
                                      <td className="cell-strong">{formatDecimal(item.quantity)} {item.unit_of_measure}</td>
                                      <td>{formatDecimal(item.dispensed_quantity)}</td>
                                      <td>{formatDecimal(rem)}</td>
                                      <td>{formatDecimal(avail)} {item.unit_of_measure}</td>
                                      <td>{item.instructions || "—"}</td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
              <section className="card">
                <div className="card-head">
                  <div>
                    <h2>Pharmacy Visit Queue</h2>
                    <p>Visits currently in the Pharmacy stage (Emergency prioritized first).</p>
                  </div>
                </div>
                {queue.length === 0 ? (
                  <EmptyState icon="bi-people" title="No visits waiting at Pharmacy">
                    Visits routed to Pharmacy will appear here.
                  </EmptyState>
                ) : (
                  <div className="table-wrap" role="region" aria-label="Visits waiting at Pharmacy" tabIndex={0}>
                    <table aria-label="Visits waiting at Pharmacy">
                      <thead><tr><th scope="col">Visit ID</th><th scope="col">Patient</th><th scope="col">Priority</th><th scope="col">Status</th><th scope="col">Created</th><th scope="col">Actions</th></tr></thead>
                      <tbody>
                        {queue.map((v) => (
                          <tr key={v.visit_id}>
                            <th scope="row" className="cell-strong">{v.visit_id}</th>
                            <td><span className="cell-strong">{v.patient_name}</span><span className="cell-sub">{v.patient_business_id}</span></td>
                            <td><StatusBadge value={v.priority} /></td>
                            <td><StatusBadge value={v.status} /></td>
                            <td>{formatDateTime(v.created_at)}</td>
                            <td>
                              {isPharmacyAssistant ? (
                                <div className="row-actions">
                                  <button type="button" className="btn btn-light btn-sm" onClick={() => setVisitMove({ visit: v, target: "Printing" })}>
                                    Send to Printing
                                  </button>
                                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setVisitMove({ visit: v, target: "Completed" })}>
                                    Complete Visit
                                  </button>
                                </div>
                              ) : (
                                <span className="cell-sub">Pharmacy Assistant action</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="card">
                <div className="card-head">
                  <div>
                    <h2>Dispensing History</h2>
                    <p>Completed medicine dispensings with FEFO batch allocations.</p>
                  </div>
                </div>
                {dispensings.length === 0 ? (
                  <EmptyState icon="bi-capsule" title="No dispensing records yet">
                    Use &ldquo;Dispense Prescription&rdquo; to dispense an issued prescription.
                  </EmptyState>
                ) : (
                  <div className="table-wrap" role="region" aria-label="Pharmacy dispensing history" tabIndex={0}>
                    <table aria-label="Pharmacy dispensing history">
                      <thead><tr><th scope="col">Dispensing #</th><th scope="col">Prescription / Visit</th><th scope="col">Patient</th><th scope="col">Dispensing Staff</th><th scope="col">Items</th><th scope="col">Dispensed At</th><th scope="col">Notes</th><th scope="col">Actions</th></tr></thead>
                      <tbody>
                        {dispensings.map((d) => (
                          <tr key={d.id}>
                            <th scope="row" className="cell-strong">{d.dispensing_number}</th>
                            <td>
                              <span className="cell-strong">{d.prescription_number || `#${d.prescription_id}`}</span>
                              {d.visit_id && <span className="cell-sub">{d.visit_id}</span>}
                            </td>
                            <td>{d.patient_name || "—"}</td>
                            <td>{d.dispensed_by_name || `Staff #${d.dispensed_by_user_id}`}</td>
                            <td>{d.items.length}</td>
                            <td>{formatDateTime(d.dispensed_at)}</td>
                            <td>{d.notes || "—"}</td>
                            <td><IconButton icon="bi-eye" title="View dispensed items" onClick={() => setDispenseDetail(d)} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {tab === "stock" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
              <section className="card">
                <div className="card-head">
                  <div><h2>Medicine Stock Balances</h2><p>Usable, near-expiry, and expired inventory per medicine.</p></div>
                  <select className="select" value={stockFilter} onChange={(e) => setStockFilter(e.target.value)} aria-label="Filter stock balances">
                    <option value="all">All medicines</option>
                    <option value="low">Low stock only</option>
                    <option value="near_expiry">Near expiry only</option>
                  </select>
                </div>
                {filteredBalances.length === 0 ? (
                  <EmptyState icon="bi-box-seam" title="No stock balances match filter" />
                ) : (
                  <div className="table-wrap" role="region" aria-label="Medicine stock balances" tabIndex={0}>
                    <table aria-label="Medicine stock balances">
                      <thead><tr><th scope="col">Code</th><th scope="col">Medicine</th><th scope="col">Usable</th><th scope="col">Near Expiry</th><th scope="col">Expired</th><th scope="col">Reorder Level</th><th scope="col">Batches</th><th scope="col">Alert</th></tr></thead>
                      <tbody>
                        {filteredBalances.map((b) => (
                          <tr key={b.medicine_id}>
                            <th scope="row" className="cell-strong">{b.medicine_code}</th>
                            <td><span className="cell-strong">{b.generic_name}</span><span className="cell-sub">{b.brand_name || ""} {b.strength || ""} · {b.unit_of_measure}</span></td>
                            <td className="cell-strong">{formatDecimal(b.usable_stock)}</td>
                            <td>{formatDecimal(b.near_expiry_stock)}</td>
                            <td>{formatDecimal(b.expired_stock)}</td>
                            <td>{b.reorder_level}</td>
                            <td>{b.available_batch_count}</td>
                            <td>
                              {b.is_low_stock ? <StatusBadge value="Low Stock" /> : Number(b.near_expiry_stock) > 0 ? <StatusBadge value="Near Expiry" /> : <StatusBadge value="Active" tone="success" />}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="card">
                <div className="card-head">
                  <div><h2>Stock Batches</h2><p>Inspect batches and record audited stock adjustments.</p></div>
                  <div className="row-actions">
                    <select className="select" value={batchMedFilter} onChange={(e) => setBatchMedFilter(e.target.value)} aria-label="Filter batches by medicine">
                      <option value="">All medicines</option>
                      {medicines.map((m) => <option key={m.id} value={m.id}>{m.medicine_code} — {m.generic_name}</option>)}
                    </select>
                    <label className="checkbox-row">
                      <input type="checkbox" checked={includeExpired} onChange={(e) => setIncludeExpired(e.target.checked)} />
                      <span>Include expired</span>
                    </label>
                  </div>
                </div>
                {batches.length === 0 ? (
                  <EmptyState icon="bi-layers" title="No stock batches found" />
                ) : (
                  <div className="table-wrap" role="region" aria-label="Medicine stock batches" tabIndex={0}>
                    <table aria-label="Medicine stock batches">
                      <thead><tr><th scope="col">Batch #</th><th scope="col">Medicine</th><th scope="col">Expiry</th><th scope="col">Received</th><th scope="col">Available</th><th scope="col">Cost</th><th scope="col">Actions</th></tr></thead>
                      <tbody>
                        {batches.map((b) => (
                          <tr key={b.id}>
                            <th scope="row" className="cell-strong">{b.batch_number}</th>
                            <td>{medLabel(b.medicine_id)}</td>
                            <td>{formatDate(b.expiry_date)}</td>
                            <td>{formatDecimal(b.received_quantity)}</td>
                            <td className="cell-strong">{formatDecimal(b.available_quantity)}</td>
                            <td>{formatCurrency(b.purchase_cost)}</td>
                            <td><IconButton icon="bi-sliders" title="Adjust stock" onClick={() => setAdjustBatch(b)} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          )}

          {tab === "po" && (
            <section className="card">
              <div className="card-head">
                <div><h2>Purchase Orders</h2><p>Create draft orders, mark ordered, and receive batches into stock.</p></div>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setPoModalOpen(true)}>
                  <i className="bi bi-plus-lg" /> New Purchase Order
                </button>
              </div>
              {purchaseOrders.length === 0 ? (
                <EmptyState icon="bi-receipt" title="No purchase orders">Create a draft purchase order for a supplier.</EmptyState>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                  {purchaseOrders.map((po) => (
                    <div key={po.id} className="subcard">
                      <div className="card-head" style={{ marginBottom: 10 }}>
                        <div>
                          <strong>{po.order_number}</strong> — {supById.get(po.supplier_id)?.name || `Supplier #${po.supplier_id}`}
                          <span className="cell-sub">
                            Created {formatDateTime(po.created_at)}
                            {po.expected_delivery_date ? ` · Expected ${formatDate(po.expected_delivery_date)}` : ""}
                          </span>
                        </div>
                        <div className="row-actions">
                          <StatusBadge value={po.status} />
                          {po.status === "Draft" && (
                            <button type="button" className="btn btn-primary btn-sm" onClick={() => setOrderPoConfirm(po)}>
                              Mark Ordered
                            </button>
                          )}
                        </div>
                      </div>
                      <div className="table-wrap" role="region" aria-label={`Items for purchase order ${po.order_number}`} tabIndex={0}>
                        <table className="table-compact" aria-label={`Items for purchase order ${po.order_number}`}>
                          <thead><tr><th scope="col">Medicine</th><th scope="col">Ordered</th><th scope="col">Received</th><th scope="col">Unit Cost</th><th scope="col">Action</th></tr></thead>
                          <tbody>
                            {po.items.map((item) => {
                              const canReceive = ["Ordered", "Partially Received"].includes(po.status) && Number(item.quantity_received) < Number(item.quantity_ordered);
                              return (
                                <tr key={item.id}>
                                  <th scope="row" className="cell-strong">{medLabel(item.medicine_id)}</th>
                                  <td>{formatDecimal(item.quantity_ordered)}</td>
                                  <td>{formatDecimal(item.quantity_received)}</td>
                                  <td>{formatCurrency(item.unit_cost)}</td>
                                  <td>
                                    {canReceive ? (
                                      <button type="button" className="btn btn-light btn-sm" onClick={() => setReceiveTarget({ po, item })}>
                                        Receive Batch
                                      </button>
                                    ) : "—"}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {tab === "medicines" && (
            <section className="card">
              <div className="card-head">
                <div>
                  <h2>Medicines Catalog</h2>
                  <p>Search and filter pharmacy medicines by category, generic/brand name, or status.</p>
                </div>
                <div className="row-actions">
                  <button type="button" className="btn btn-light btn-sm" onClick={() => setTab("categories")}>
                    <i className="bi bi-tags" /> Manage Categories
                  </button>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setMedModal({ open: true, med: null })}>
                    <i className="bi bi-plus-lg" /> Add Medicine
                  </button>
                </div>
              </div>

              <div className="toolbar">
                <div className="input-icon">
                  <i className="bi bi-search" aria-hidden="true" />
                  <input
                    className="input"
                    placeholder="Search code, medicine name, or category..."
                    aria-label="Search medicines"
                    value={medSearch}
                    onChange={(e) => setMedSearch(e.target.value)}
                  />
                </div>
                <select
                  className="select"
                  aria-label="Filter medicines by category"
                  value={medCategoryFilter}
                  onChange={(e) => setMedCategoryFilter(e.target.value)}
                >
                  <option value="">All categories</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}{!c.is_active ? " (Inactive)" : ""}
                    </option>
                  ))}
                </select>
                <select
                  className="select"
                  aria-label="Filter medicines by status"
                  value={medStatusFilter}
                  onChange={(e) => setMedStatusFilter(e.target.value)}
                >
                  <option value="all">All statuses</option>
                  <option value="active">Active only</option>
                  <option value="inactive">Inactive only</option>
                </select>
              </div>

              {medicines.length === 0 ? (
                <EmptyState icon="bi-journal-medical" title="No medicines defined">
                  Register medicines and assign each to an active category.
                </EmptyState>
              ) : filteredMedicines.length === 0 ? (
                <EmptyState icon="bi-search" title="No medicines match filters">
                  Adjust your search query or category filter.
                </EmptyState>
              ) : (
                <div className="table-wrap" role="region" aria-label="Pharmacy medicines catalog" tabIndex={0}>
                  <table aria-label="Pharmacy medicines catalog">
                    <thead><tr><th scope="col">ID / Code</th><th scope="col">Name</th><th scope="col">Category</th><th scope="col">Form / UoM</th><th scope="col">Price</th><th scope="col">Reorder</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
                    <tbody>
                      {filteredMedicines.map((m) => {
                        const catObj = catById.get(m.category_id);
                        const catName = resolveCategoryName(m);
                        const catInactive = catObj && !catObj.is_active;
                        return (
                          <tr key={m.id}>
                            <th scope="row"><span className="cell-strong">{m.medicine_code}</span><span className="cell-sub">ID #{m.id}</span></th>
                            <td><span className="cell-strong">{m.generic_name}</span><span className="cell-sub">{m.brand_name || "Generic"} {m.strength || ""}</span></td>
                            <td>
                              <span>{catName}</span>
                              {catInactive && <span className="cell-sub">Inactive category</span>}
                            </td>
                            <td>{m.dosage_form} · {m.unit_of_measure}</td>
                            <td>{formatCurrency(m.selling_price)}</td>
                            <td>{m.reorder_level}</td>
                            <td><StatusBadge value={m.is_active ? "Active" : "Inactive"} /></td>
                            <td><IconButton icon="bi-pencil" title={`Edit medicine ${m.medicine_code}`} onClick={() => setMedModal({ open: true, med: m })} /></td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}

          {tab === "categories" && (
            <section className="card">
              <div className="card-head">
                <div>
                  <h2>Medicine Categories</h2>
                  <p>Manage therapeutic categories used to classify and filter pharmacy medicines.</p>
                </div>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setCatModal({ open: true, cat: null })}>
                  <i className="bi bi-plus-lg" /> Add Category
                </button>
              </div>

              <div className="toolbar">
                <div className="input-icon">
                  <i className="bi bi-search" aria-hidden="true" />
                  <input
                    className="input"
                    placeholder="Search categories by name or description..."
                    aria-label="Search medicine categories"
                    value={catSearch}
                    onChange={(e) => setCatSearch(e.target.value)}
                  />
                </div>
                <select
                  className="select"
                  aria-label="Filter category status"
                  value={catStatusFilter}
                  onChange={(e) => setCatStatusFilter(e.target.value)}
                >
                  <option value="all">All statuses ({categories.length})</option>
                  <option value="active">Active ({categories.filter((c) => c.is_active).length})</option>
                  <option value="inactive">Inactive ({categories.filter((c) => !c.is_active).length})</option>
                </select>
              </div>

              {categories.length === 0 ? (
                <EmptyState icon="bi-tags" title="No medicine categories found">
                  Add a medicine category to start organizing pharmacy inventory.
                </EmptyState>
              ) : filteredCategories.length === 0 ? (
                <EmptyState icon="bi-search" title="No categories match your search">
                  Try a different category name or status filter.
                </EmptyState>
              ) : (
                <div className="table-wrap" role="region" aria-label="Medicine categories" tabIndex={0}>
                  <table aria-label="Medicine categories">
                    <thead>
                      <tr>
                        <th scope="col">Name</th>
                        <th scope="col">Description</th>
                        <th scope="col">Medicines</th>
                        <th scope="col">Status</th>
                        <th scope="col">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredCategories.map((c) => {
                        const linkedCount = medCountByCatId.get(c.id) || 0;
                        return (
                          <tr key={c.id}>
                            <th scope="row" className="cell-strong">{c.name}</th>
                            <td>{c.description || "—"}</td>
                            <td>{linkedCount}</td>
                            <td><StatusBadge value={c.is_active ? "Active" : "Inactive"} /></td>
                            <td>
                              <div className="row-actions">
                                <IconButton
                                  icon="bi-pencil"
                                  title={`Edit category ${c.name}`}
                                  onClick={() => setCatModal({ open: true, cat: c })}
                                />
                                {c.is_active ? (
                                  <button
                                    type="button"
                                    className="btn btn-light btn-sm"
                                    aria-label={`Deactivate category ${c.name}`}
                                    onClick={() => {
                                      setCatToggleError("");
                                      setCatStatusToggle({ category: c, nextActive: false });
                                    }}
                                  >
                                    Deactivate
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    className="btn btn-light btn-sm"
                                    aria-label={`Activate category ${c.name}`}
                                    onClick={() => {
                                      setCatToggleError("");
                                      setCatStatusToggle({ category: c, nextActive: true });
                                    }}
                                  >
                                    Activate
                                  </button>
                                )}
                              </div>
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

          {tab === "suppliers" && (
            <section className="card">
              <div className="card-head">
                <div><h2>Suppliers</h2><p>Manage pharmaceutical vendors for purchase orders.</p></div>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setSupModal({ open: true, sup: null })}>
                  <i className="bi bi-plus-lg" /> Add Supplier
                </button>
              </div>
              {suppliers.length === 0 ? (
                <EmptyState icon="bi-truck" title="No suppliers found" />
              ) : (
                <div className="table-wrap" role="region" aria-label="Pharmacy suppliers" tabIndex={0}>
                  <table aria-label="Pharmacy suppliers">
                    <thead><tr><th scope="col">Name</th><th scope="col">Contact</th><th scope="col">Phone</th><th scope="col">Email</th><th scope="col">Status</th><th scope="col">Action</th></tr></thead>
                    <tbody>
                      {suppliers.map((s) => (
                        <tr key={s.id}>
                          <th scope="row" className="cell-strong">{s.name}</th>
                          <td>{s.contact_person || "—"}</td>
                          <td>{s.phone || "—"}</td>
                          <td>{s.email || "—"}</td>
                          <td><StatusBadge value={s.is_active ? "Active" : "Inactive"} /></td>
                          <td><IconButton icon="bi-pencil" title="Edit supplier" onClick={() => setSupModal({ open: true, sup: s })} /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </TabPanel>
      )}

      {dispenseOpen && (
        <DispenseModal
          initialPrescription={dispenseTargetRx}
          onClose={() => {
            setDispenseOpen(false);
            setDispenseTargetRx(null);
          }}
          onSaved={async (msg) => {
            setDispenseOpen(false);
            setDispenseTargetRx(null);
            toast.success(msg);
            await loadAll();
          }}
        />
      )}

      {dispenseDetail && (
        <Modal
          title={`Dispensing ${dispenseDetail.dispensing_number}`}
          subtitle={`${dispenseDetail.prescription_number || `Prescription #${dispenseDetail.prescription_id}`}${dispenseDetail.dispensed_by_name ? ` · Dispensed by ${dispenseDetail.dispensed_by_name}` : ""} · ${formatDateTime(dispenseDetail.dispensed_at)}`}
          size="lg"
          onClose={() => setDispenseDetail(null)}
          footer={<button type="button" className="btn btn-light" onClick={() => setDispenseDetail(null)}>Close</button>}
        >
          <div className="table-wrap" role="region" aria-label={`Dispensed items for ${dispenseDetail.dispensing_number}`} tabIndex={0}>
            <table className="table-compact" aria-label={`Dispensed items for ${dispenseDetail.dispensing_number}`}>
              <thead><tr><th scope="col">Medication / Item</th><th scope="col">Stock Batch</th><th scope="col">Quantity</th><th scope="col">Unit</th></tr></thead>
              <tbody>
                {dispenseDetail.items.map((i) => (
                  <tr key={i.id}>
                    <th scope="row" className="cell-strong">{i.medicine_name || `Item #${i.prescription_item_id}`}</th>
                    <td>{i.batch_number || `Batch #${i.stock_batch_id}`}</td>
                    <td className="cell-strong">{formatDecimal(i.quantity)}</td>
                    <td>{i.unit_of_measure}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Modal>
      )}

      {adjustBatch && (
        <AdjustBatchModal
          batch={adjustBatch}
          medicineLabel={medLabel(adjustBatch.medicine_id)}
          onClose={() => setAdjustBatch(null)}
          onSaved={async (msg) => {
            setAdjustBatch(null);
            toast.success(msg);
            await loadAll();
          }}
        />
      )}

      {poModalOpen && (
        <CreatePOModal
          suppliers={suppliers}
          medicines={medicines}
          onClose={() => setPoModalOpen(false)}
          onSaved={async (msg) => {
            setPoModalOpen(false);
            toast.success(msg);
            await loadAll();
          }}
        />
      )}

      {receiveTarget && (
        <ReceivePOItemModal
          po={receiveTarget.po}
          item={receiveTarget.item}
          medicineLabel={medLabel(receiveTarget.item.medicine_id)}
          onClose={() => setReceiveTarget(null)}
          onSaved={async (msg) => {
            setReceiveTarget(null);
            toast.success(msg);
            await loadAll();
          }}
        />
      )}

      {medModal.open && (
        <MedicineModal
          medicine={medModal.med}
          categories={categories}
          onClose={() => setMedModal({ open: false, med: null })}
          onSaved={async (msg) => {
            setMedModal({ open: false, med: null });
            toast.success(msg);
            await loadAll();
          }}
        />
      )}

      {supModal.open && (
        <SupplierModal
          supplier={supModal.sup}
          onClose={() => setSupModal({ open: false, sup: null })}
          onSaved={async (msg) => {
            setSupModal({ open: false, sup: null });
            toast.success(msg);
            await loadAll();
          }}
        />
      )}

      {catModal.open && (
        <CategoryModal
          category={catModal.cat}
          onClose={() => setCatModal({ open: false, cat: null })}
          onSaved={async (msg) => {
            setCatModal({ open: false, cat: null });
            toast.success(msg);
            await loadAll();
          }}
        />
      )}

      {catStatusToggle && (
        <ConfirmDialog
          title={
            catStatusToggle.nextActive
              ? `Activate "${catStatusToggle.category.name}"?`
              : `Deactivate "${catStatusToggle.category.name}"?`
          }
          message={
            catStatusToggle.nextActive
              ? `Reactivating "${catStatusToggle.category.name}" will make it selectable when adding or editing medicines.`
              : `Deactivating "${catStatusToggle.category.name}" hides it from new medicine registrations while preserving all existing medicines linked to this category.`
          }
          confirmLabel={catStatusToggle.nextActive ? "Activate Category" : "Deactivate Category"}
          danger={!catStatusToggle.nextActive}
          busy={catToggleBusy}
          error={catToggleError}
          onConfirm={confirmCategoryStatusChange}
          onCancel={() => {
            if (!catToggleBusy) {
              setCatStatusToggle(null);
              setCatToggleError("");
            }
          }}
        />
      )}

      {visitMove && (
        <ConfirmDialog
          title={`Move Visit to ${visitMove.target}?`}
          message={`Move visit ${visitMove.visit.visit_id} (${visitMove.visit.patient_name}) from Pharmacy to ${visitMove.target}?`}
          confirmLabel={`Move to ${visitMove.target}`}
          busy={moveBusy}
          onConfirm={moveVisit}
          onCancel={() => setVisitMove(null)}
        />
      )}

      {orderPoConfirm && (
        <ConfirmDialog
          title="Mark Purchase Order as Ordered?"
          message={`Submit ${orderPoConfirm.order_number} as Ordered so stock batches can be received against it?`}
          confirmLabel="Mark Ordered"
          busy={moveBusy}
          onConfirm={markPoOrdered}
          onCancel={() => setOrderPoConfirm(null)}
        />
      )}
    </AppShell>
  );
}

