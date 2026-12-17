import { useCallback, useEffect, useState } from "react";
import { api } from "../../api/client";
import { useToast } from "../Toast";
import { Alert, ConfirmDialog, Field, LoadingBlock, Modal, Spinner, StatusBadge } from "../ui";
import { formatDateTime } from "../../lib/format";

export default function VerifyOrderModal({ orderId, onClose, onChanged }) {
  const toast = useToast();
  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reverifyItem, setReverifyItem] = useState(null);
  const [reverifyReason, setReverifyReason] = useState("");
  const [confirmFinalize, setConfirmFinalize] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setOrder(await api(`/laboratory/orders/${orderId}`));
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    load();
  }, [load]);

  async function submitReverify(event) {
    event.preventDefault();
    if (reverifyReason.trim().length < 3) {
      return setError("Enter a re-verification reason (at least 3 characters).");
    }
    setBusy(true);
    setError("");
    try {
      const updated = await api(`/laboratory/items/${reverifyItem.item_id}/reverify`, {
        method: "POST",
        body: { reason: reverifyReason.trim() },
      });
      setOrder(updated);
      setReverifyItem(null);
      setReverifyReason("");
      toast.info(`Sent ${reverifyItem.test_code} back for re-verification.`);
      await onChanged();
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  async function finalizeOrder() {
    setBusy(true);
    setError("");
    try {
      const report = await api(`/laboratory/orders/${orderId}/finalize`, { method: "POST" });
      setConfirmFinalize(false);
      toast.success(`Report ${report.report_code} finalized!`);
      await onChanged(report.report_id);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  const activeItems = order?.items?.filter((i) => i.status !== "Cancelled") || [];
  const allReady = activeItems.length > 0 && activeItems.every((i) => i.status === "Pending Verification");

  return (
    <Modal
      title={order ? `Verify Order ${order.order_code}` : "Verify Laboratory Order"}
      subtitle={order ? `${order.patient_name} (${order.patient_id}) · Visit ${order.visit_id}${order.ordered_by_name ? ` · Ordered by ${order.ordered_by_name}` : ""}` : ""}
      size="xl"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Close</button>
          {order && !order.report_id && allReady && (
            <button type="button" className="btn btn-primary" onClick={() => setConfirmFinalize(true)} disabled={busy}>
              <i className="bi bi-patch-check" /> Finalize &amp; Issue Report
            </button>
          )}
        </>
      }
    >
      <Alert>{error}</Alert>
      {loading ? (
        <LoadingBlock text="Loading order and results..." />
      ) : order && (
        <>
          {order.clinical_notes && (
            <div className="subcard">
              <strong>Ordering Doctor Notes:</strong> {order.clinical_notes}
            </div>
          )}

          {order.items.map((item) => (
            <div key={item.item_id} className="subcard">
              <div className="card-head" style={{ marginBottom: 8 }}>
                <div>
                  <strong>{item.test_code} — {item.test_name}</strong>
                  <span className="cell-sub">
                    Specimen: {item.specimen_type}
                    {item.sample_code ? ` · Sample ${item.sample_code}` : ""}
                    {item.instructions ? ` · Instructions: ${item.instructions}` : ""}
                  </span>
                </div>
                <div className="row-actions">
                  {item.priority && <StatusBadge value={item.priority} />}
                  <StatusBadge value={item.status} />
                  {item.status === "Pending Verification" && (
                    <button
                      type="button"
                      className="btn btn-light btn-sm"
                      onClick={() => { setReverifyItem(item); setReverifyReason(""); }}
                    >
                      <i className="bi bi-arrow-repeat" /> Request Reverification
                    </button>
                  )}
                </div>
              </div>

              {item.results && item.results.length > 0 ? (
                <div className="table-wrap" role="region" aria-label={`Laboratory results for ${item.test_code}`} tabIndex={0}>
                  <table className="table-compact" aria-label={`Laboratory results for ${item.test_code}`}>
                    <thead>
                      <tr><th scope="col">Analyte</th><th scope="col">Value</th><th scope="col">Unit</th><th scope="col">Reference Range</th><th scope="col">Flag</th><th scope="col">Notes</th></tr>
                    </thead>
                    <tbody>
                      {item.results.map((r) => (
                        <tr key={r.id}>
                          <th scope="row" className="cell-strong">{r.analyte_name} <span className="cell-sub">{r.analyte_code}</span></th>
                          <td className="cell-strong">{r.result_value}</td>
                          <td>{r.unit || "—"}</td>
                          <td>{r.reference_range || "—"}</td>
                          <td>{r.abnormal_flag === true ? <StatusBadge value="Abnormal" tone="danger" /> : r.abnormal_flag === false ? <StatusBadge value="Normal" tone="success" /> : "—"}</td>
                          <td>{r.notes || "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="cell-sub">No results entered yet for this test.</p>
              )}
            </div>
          ))}

          {reverifyItem && (
            <form className="subcard" onSubmit={submitReverify}>
              <h3 className="section-title" style={{ marginBottom: 8 }}>Request Re-verification: {reverifyItem.test_code}</h3>
              <Field label="Reason for Lab Assistant" htmlFor="rev-reason" required>
                <textarea id="rev-reason" className="textarea" rows={2} value={reverifyReason} onChange={(e) => setReverifyReason(e.target.value)} />
              </Field>
              <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
                <button type="button" className="btn btn-light btn-sm" onClick={() => setReverifyItem(null)} disabled={busy}>Cancel</button>
                <button type="submit" className="btn btn-danger btn-sm" disabled={busy}>
                  {busy && <Spinner small />} Send for Re-verification
                </button>
              </div>
            </form>
          )}

          {confirmFinalize && (
            <ConfirmDialog
              title="Finalize Laboratory Report?"
              message={`All ${activeItems.length} active test(s) are pending verification. Finalizing will generate an official laboratory report and make results visible to the ordering doctor.`}
              confirmLabel="Finalize Report"
              busy={busy}
              error={error}
              onConfirm={finalizeOrder}
              onCancel={() => setConfirmFinalize(false)}
            />
          )}
        </>
      )}
    </Modal>
  );
}
