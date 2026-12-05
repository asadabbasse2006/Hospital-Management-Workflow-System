import { useCallback, useEffect, useMemo, useState } from "react";
import { api, buildQuery, fetchAll } from "../api/client";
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
import { formatCurrency, formatDateTime, formatDecimal } from "../lib/format";

const PAGE_SIZE = 10;
import { paginate } from "../lib/pagination";
const INVOICE_STATUSES = ["Unpaid", "Partially Paid", "Paid", "Cancelled"];
const PAYMENT_METHODS = ["Cash", "Card", "Bank Transfer", "Online"];

function CreateInvoiceModal({ visits, onClose, onCreated }) {
  const [visitSearch, setVisitSearch] = useState("");
  const [visitId, setVisitId] = useState("");
  const [feeOverride, setFeeOverride] = useState("");
  const [discount, setDiscount] = useState("0");
  const [notes, setNotes] = useState("");
  const [items, setItems] = useState([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const matchingVisits = useMemo(() => {
    const q = visitSearch.trim().toLowerCase();
    return visits
      .filter((v) => {
        if (!q) return true;
        return `${v.visit_id} ${v.patient_name} ${v.patient_business_id} ${v.doctor_name}`
          .toLowerCase()
          .includes(q);
      })
      .slice(0, 20);
  }, [visits, visitSearch]);

  const selectedVisit = visits.find((v) => v.visit_id === visitId);

  function addLineItem() {
    setItems((prev) => [...prev, { description: "", quantity: "1", unit_price: "0.00" }]);
  }

  function updateItem(idx, key, val) {
    setItems((prev) => prev.map((item, i) => (i === idx ? { ...item, [key]: val } : item)));
  }

  function removeItem(idx) {
    setItems((prev) => prev.filter((_, i) => i !== idx));
  }

  async function submit(event) {
    event.preventDefault();
    setError("");

    const vId = visitId.trim().toUpperCase();
    if (!vId) return setError("Please select or enter a Visit ID.");

    let overrideVal = null;
    if (feeOverride.trim() !== "") {
      const parsedOverride = Number(feeOverride);
      if (Number.isNaN(parsedOverride) || parsedOverride < 0) {
        return setError("Consultation fee override must be 0 or greater.");
      }
      overrideVal = parsedOverride.toFixed(2);
    }

    const parsedDiscount = Number(discount || 0);
    if (Number.isNaN(parsedDiscount) || parsedDiscount < 0) {
      return setError("Discount amount must be 0 or greater.");
    }

    const formattedItems = [];
    for (let i = 0; i < items.length; i += 1) {
      const row = items[i];
      const desc = row.description.trim();
      const qty = Number(row.quantity);
      const price = Number(row.unit_price);
      if (!desc) return setError(`Line item #${i + 1}: description is required.`);
      if (Number.isNaN(qty) || qty <= 0) return setError(`Line item #${i + 1}: quantity must be greater than 0.`);
      if (Number.isNaN(price) || price < 0) return setError(`Line item #${i + 1}: unit price must be 0 or greater.`);
      formattedItems.push({
        description: desc,
        quantity: qty.toFixed(2),
        unit_price: price.toFixed(2),
      });
    }

    setBusy(true);
    try {
      const created = await api("/billing/invoices", {
        method: "POST",
        body: {
          visit_business_id: vId,
          consultation_fee_override: overrideVal,
          items: formattedItems,
          discount_amount: parsedDiscount.toFixed(2),
          notes: notes.trim() || null,
        },
      });
      await onCreated(created);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Create Invoice"
      subtitle="Bill consultation fee and optional charges for a visit."
      size="lg"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="create-invoice-form" className="btn btn-primary" disabled={busy}>
            {busy && <Spinner small />} Create Invoice
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <form id="create-invoice-form" onSubmit={submit} noValidate>
        <Field label="Visit" htmlFor="inv-visit-id" required hint="Select a visit from the list or enter a Visit ID (e.g. VIS-2026-00001).">
          <div className="form-grid">
            <input
              id="inv-visit-search"
              className="input"
              placeholder="Filter visits by ID, patient, or doctor..."
              value={visitSearch}
              onChange={(e) => setVisitSearch(e.target.value)}
            />
            <input
              id="inv-visit-id"
              className="input"
              placeholder="Visit ID (e.g. VIS-2026-00001)"
              value={visitId}
              onChange={(e) => setVisitId(e.target.value)}
            />
          </div>
          {matchingVisits.length > 0 && (
            <div className="picker">
              {matchingVisits.map((v) => (
                <button
                  type="button"
                  key={v.visit_id}
                  onClick={() => setVisitId(v.visit_id)}
                >
                  <span className="cell-strong">{v.visit_id} — {v.patient_name} ({v.patient_business_id})</span>
                  <span className="cell-sub">{v.doctor_name} · Stage: {v.status} · {v.priority}</span>
                </button>
              ))}
            </div>
          )}
          {selectedVisit && (
            <div className="picked" style={{ marginTop: 8 }}>
              Selected: {selectedVisit.visit_id} · {selectedVisit.patient_name} · Dr. {selectedVisit.doctor_name}
            </div>
          )}
        </Field>

        <div className="form-grid">
          <Field
            label="Consultation fee override (PKR)"
            htmlFor="inv-fee-override"
            hint="Leave blank to use the assigned doctor's default fee."
          >
            <input
              id="inv-fee-override"
              type="number"
              min="0"
              step="0.01"
              className="input"
              placeholder="Default doctor fee"
              value={feeOverride}
              onChange={(e) => setFeeOverride(e.target.value)}
            />
          </Field>

          <Field label="Discount amount (PKR)" htmlFor="inv-discount">
            <input
              id="inv-discount"
              type="number"
              min="0"
              step="0.01"
              className="input"
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
            />
          </Field>
        </div>

        <div className="subcard" style={{ marginBottom: 14 }}>
          <div className="card-head" style={{ marginBottom: 10 }}>
            <div>
              <h2>Additional Line Items</h2>
              <p>Optional procedures, consumables, or other visit charges.</p>
            </div>
            <button type="button" className="btn btn-light btn-sm" onClick={addLineItem}>
              <i className="bi bi-plus-lg" /> Add item
            </button>
          </div>
          {items.length === 0 ? (
            <p className="cell-sub">Only the doctor consultation fee will be billed.</p>
          ) : (
            items.map((item, idx) => (
              <div key={idx} style={{ display: "grid", gridTemplateColumns: "2fr 90px 120px auto", gap: 8, marginBottom: 8, alignItems: "center" }}>
                <input
                  className="input"
                  placeholder="Description"
                  aria-label={`Item ${idx + 1} description`}
                  value={item.description}
                  onChange={(e) => updateItem(idx, "description", e.target.value)}
                />
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  className="input"
                  placeholder="Qty"
                  aria-label={`Item ${idx + 1} quantity`}
                  value={item.quantity}
                  onChange={(e) => updateItem(idx, "quantity", e.target.value)}
                />
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  className="input"
                  placeholder="Unit price"
                  aria-label={`Item ${idx + 1} unit price`}
                  value={item.unit_price}
                  onChange={(e) => updateItem(idx, "unit_price", e.target.value)}
                />
                <IconButton icon="bi-trash" tone="danger" title="Remove item" onClick={() => removeItem(idx)} />
              </div>
            ))
          )}
        </div>

        <Field label="Notes" htmlFor="inv-notes">
          <textarea
            id="inv-notes"
            className="textarea"
            rows={2}
            placeholder="Optional invoice remarks..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}

function InvoiceDetailModal({ invoiceNumber, onClose, onPaid }) {
  const toast = useToast();
  const [invoice, setInvoice] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [payAmount, setPayAmount] = useState("");
  const [payMethod, setPayMethod] = useState("Cash");
  const [reference, setReference] = useState("");
  const [payNotes, setPayNotes] = useState("");
  const [payBusy, setPayBusy] = useState(false);
  const [payError, setPayError] = useState("");

  const loadDetail = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api(`/billing/invoices/${encodeURIComponent(invoiceNumber)}`);
      setInvoice(data);
      setPayAmount(Number(data.outstanding_balance) > 0 ? String(data.outstanding_balance) : "");
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [invoiceNumber]);

  useEffect(() => {
    loadDetail();
  }, [loadDetail]);

  async function submitPayment(event) {
    event.preventDefault();
    if (!invoice) return;
    setPayError("");
    const amt = Number(payAmount);
    if (Number.isNaN(amt) || amt <= 0) return setPayError("Enter a payment amount greater than 0.");
    if (amt > Number(invoice.outstanding_balance)) {
      return setPayError(`Payment cannot exceed the outstanding balance (${formatCurrency(invoice.outstanding_balance)}).`);
    }
    setPayBusy(true);
    try {
      const updated = await api(`/billing/invoices/${encodeURIComponent(invoice.invoice_number)}/payments`, {
        method: "POST",
        body: {
          amount: amt.toFixed(2),
          payment_method: payMethod,
          reference_number: reference.trim() || null,
          notes: payNotes.trim() || null,
        },
      });
      setInvoice(updated);
      setReference("");
      setPayNotes("");
      setPayAmount(Number(updated.outstanding_balance) > 0 ? String(updated.outstanding_balance) : "");
      toast.success("Payment recorded successfully.");
      await onPaid();
    } catch (e) {
      if (!e.redirecting) setPayError(e.message);
    } finally {
      setPayBusy(false);
    }
  }

  return (
    <Modal
      title={`Invoice ${invoiceNumber}`}
      subtitle={invoice ? `Created ${formatDateTime(invoice.created_at)}` : "Loading invoice..."}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={() => window.print()}>
            <i className="bi bi-printer" /> Print
          </button>
          <button type="button" className="btn btn-primary" onClick={onClose}>Close</button>
        </>
      }
    >
      <Alert>{error}</Alert>
      {loading ? (
        <LoadingBlock text="Loading invoice details..." />
      ) : invoice && (
        <>
          <dl className="detail-list">
            <div><dt>Status</dt><dd><StatusBadge value={invoice.status} /></dd></div>
            <div><dt>Total Amount</dt><dd>{formatCurrency(invoice.total_amount)}</dd></div>
            <div><dt>Subtotal</dt><dd>{formatCurrency(invoice.subtotal)}</dd></div>
            <div><dt>Discount</dt><dd>{formatCurrency(invoice.discount_amount)}</dd></div>
            <div><dt>Amount Paid</dt><dd>{formatCurrency(invoice.amount_paid)}</dd></div>
            <div><dt>Outstanding Balance</dt><dd>{formatCurrency(invoice.outstanding_balance)}</dd></div>
          </dl>

          {invoice.notes && (
            <div className="subcard">
              <strong>Notes:</strong> {invoice.notes}
            </div>
          )}

          <div>
            <h3 className="section-title" style={{ marginBottom: 8 }}>Line Items</h3>
            <div className="table-wrap" role="region" aria-label="Invoice line items" tabIndex={0}>
              <table className="table-compact" aria-label="Invoice line items">
                <thead>
                  <tr><th scope="col">Description</th><th scope="col">Qty</th><th scope="col">Unit Price</th><th scope="col">Line Total</th></tr>
                </thead>
                <tbody>
                  {invoice.items.map((item) => (
                    <tr key={item.id}>
                      <th scope="row">{item.description}</th>
                      <td>{formatDecimal(item.quantity, 2)}</td>
                      <td>{formatCurrency(item.unit_price)}</td>
                      <td className="cell-strong">{formatCurrency(item.line_total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div>
            <h3 className="section-title" style={{ marginBottom: 8 }}>Payment History</h3>
            {invoice.payments.length === 0 ? (
              <p className="cell-sub">No payments recorded yet.</p>
            ) : (
              <div className="table-wrap" role="region" aria-label="Invoice payment history" tabIndex={0}>
                <table className="table-compact" aria-label="Invoice payment history">
                  <thead>
                    <tr><th scope="col">Date</th><th scope="col">Method</th><th scope="col">Reference</th><th scope="col">Amount</th><th scope="col">Notes</th></tr>
                  </thead>
                  <tbody>
                    {invoice.payments.map((p) => (
                      <tr key={p.id}>
                        <td>{formatDateTime(p.created_at)}</td>
                        <td>{p.payment_method}</td>
                        <td>{p.reference_number || "—"}</td>
                        <td className="cell-strong">{formatCurrency(p.amount)}</td>
                        <td>{p.notes || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {invoice.status !== "Cancelled" && Number(invoice.outstanding_balance) > 0 && (
            <form className="subcard no-print" onSubmit={submitPayment} noValidate>
              <h3 className="section-title" style={{ marginBottom: 10 }}>Record Payment</h3>
              <Alert>{payError}</Alert>
              <div className="form-grid" style={{ marginTop: payError ? 10 : 0 }}>
                <Field label="Amount (PKR)" htmlFor="pay-amt" required>
                  <input
                    id="pay-amt"
                    type="number"
                    min="0.01"
                    step="0.01"
                    className="input"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                  />
                </Field>
                <Field label="Payment method" htmlFor="pay-method" required>
                  <select id="pay-method" className="select" value={payMethod} onChange={(e) => setPayMethod(e.target.value)}>
                    {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                </Field>
                <Field label="Reference number" htmlFor="pay-ref">
                  <input id="pay-ref" className="input" placeholder="Optional receipt/txn ref" value={reference} onChange={(e) => setReference(e.target.value)} />
                </Field>
                <Field label="Notes" htmlFor="pay-notes">
                  <input id="pay-notes" className="input" placeholder="Optional notes" value={payNotes} onChange={(e) => setPayNotes(e.target.value)} />
                </Field>
              </div>
              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <button type="submit" className="btn btn-primary" disabled={payBusy}>
                  {payBusy && <Spinner small />} Record Payment
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </Modal>
  );
}

export default function BillingPage() {
  const toast = useToast();
  const [invoices, setInvoices] = useState([]);
  const [visits, setVisits] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [detailNumber, setDetailNumber] = useState(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const qs = buildQuery({ status: statusFilter });
      const [invList, visitList] = await Promise.all([
        fetchAll(`/billing/invoices${qs}`),
        fetchAll("/visits"),
      ]);
      setInvoices(invList);
      setVisits(visitList);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const visitByPk = useMemo(() => new Map(visits.map((v) => [v.id, v])), [visits]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return invoices.filter((inv) => {
      if (!q) return true;
      const v = visitByPk.get(inv.visit_id);
      const haystack = `${inv.invoice_number} ${v?.visit_id || ""} ${v?.patient_name || ""} ${v?.patient_business_id || ""}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [invoices, query, visitByPk]);

  const pageRows = paginate(filtered, page, PAGE_SIZE);
  const totalCollected = filtered.reduce((sum, inv) => sum + Number(inv.amount_paid || 0), 0);
  const totalOutstanding = filtered
    .filter((inv) => inv.status !== "Cancelled")
    .reduce((sum, inv) => sum + Number(inv.outstanding_balance || 0), 0);

  return (
    <AppShell
      title="Billing & Invoices"
      subtitle="Create visit invoices and record patient payments"
      actions={
        <>
          <button type="button" className="btn btn-light" onClick={() => { setLoading(true); load(); }} disabled={loading}>
            <i className="bi bi-arrow-clockwise" aria-hidden="true" /> Refresh
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setCreateOpen(true)}>
            <i className="bi bi-plus-lg" aria-hidden="true" /> New Invoice
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>

      <div className="grid grid-stats">
        <StatCard icon="bi-receipt-cutoff" label="Invoices" value={filtered.length} />
        <StatCard icon="bi-wallet2" label="Collected (Loaded)" value={formatCurrency(totalCollected)} tone="success" />
        <StatCard icon="bi-hourglass-split" label="Outstanding (Loaded)" value={formatCurrency(totalOutstanding)} tone={totalOutstanding > 0 ? "warning" : "success"} />
      </div>

      <section className="card">
        <div className="toolbar">
          <div className="input-icon">
            <i className="bi bi-search" aria-hidden="true" />
            <input
              className="input"
              placeholder="Search invoice #, visit ID, or patient"
              aria-label="Search invoices"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setPage(1); }}
            />
          </div>
          <select
            className="select"
            aria-label="Filter by invoice status"
            value={statusFilter}
            onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
          >
            <option value="">All statuses</option>
            {INVOICE_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>

        {loading ? (
          <LoadingBlock text="Loading invoices..." />
        ) : pageRows.length === 0 ? (
          <EmptyState icon="bi-receipt" title="No invoices found">
            Create an invoice for a visit or adjust your filters.
          </EmptyState>
        ) : (
          <div className="table-wrap" role="region" aria-label="Invoices" tabIndex={0}>
            <table aria-label="Invoices">
              <thead>
                <tr>
                  <th scope="col">Invoice #</th>
                  <th scope="col">Visit / Patient</th>
                  <th scope="col">Total</th>
                  <th scope="col">Paid</th>
                  <th scope="col">Outstanding</th>
                  <th scope="col">Status</th>
                  <th scope="col">Created</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((inv) => {
                  const visit = visitByPk.get(inv.visit_id);
                  return (
                    <tr key={inv.id}>
                      <th scope="row" className="cell-strong">{inv.invoice_number}</th>
                      <td>
                        <span className="cell-strong">{visit?.patient_name || `Patient #${inv.patient_id}`}</span>
                        <span className="cell-sub">{visit ? `${visit.visit_id} · ${visit.patient_business_id}` : `Visit #${inv.visit_id}`}</span>
                      </td>
                      <td>{formatCurrency(inv.total_amount)}</td>
                      <td>{formatCurrency(inv.amount_paid)}</td>
                      <td className="cell-strong">{formatCurrency(inv.outstanding_balance)}</td>
                      <td><StatusBadge value={inv.status} /></td>
                      <td>{formatDateTime(inv.created_at)}</td>
                      <td>
                        <IconButton icon="bi-eye" title="View invoice & payments" onClick={() => setDetailNumber(inv.invoice_number)} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {!loading && <Pagination page={page} pageSize={PAGE_SIZE} total={filtered.length} onPage={setPage} />}
      </section>

      {createOpen && (
        <CreateInvoiceModal
          visits={visits}
          onClose={() => setCreateOpen(false)}
          onCreated={async (created) => {
            setCreateOpen(false);
            toast.success(`Invoice ${created.invoice_number} created.`);
            await load();
            setDetailNumber(created.invoice_number);
          }}
        />
      )}

      {detailNumber && (
        <InvoiceDetailModal
          invoiceNumber={detailNumber}
          onClose={() => setDetailNumber(null)}
          onPaid={load}
        />
      )}
    </AppShell>
  );
}

