import { EmptyState, StatusBadge } from "../ui";
import { formatDateTime } from "../../lib/format";

export default function LabVerificationQueue({ verificationOrders, onReview }) {
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Orders Pending Verification</h2>
          <p>Review analyte values, request re-verification if needed, or finalize complete orders into official reports.</p>
        </div>
      </div>
      {verificationOrders.length === 0 ? (
        <EmptyState icon="bi-clipboard-check" title="No orders waiting for verification">
          Orders with submitted results will appear here.
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Order #</th>
                <th>Visit</th>
                <th>Patient</th>
                <th>Progress</th>
                <th>Ready</th>
                <th>Created</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {verificationOrders.map((o) => (
                <tr key={o.order_id}>
                  <td className="cell-strong">{o.order_code}</td>
                  <td>{o.visit_id}</td>
                  <td>
                    <span className="cell-strong">{o.patient_name}</span>
                    <span className="cell-sub">{o.patient_id}</span>
                  </td>
                  <td>{o.items_pending_verification} / {o.items_total} pending verification</td>
                  <td>
                    <StatusBadge
                      value={o.ready_to_finalize ? "Ready to Finalize" : `${o.items_outstanding} Pending Lab`}
                      tone={o.ready_to_finalize ? "success" : "warning"}
                    />
                  </td>
                  <td>{formatDateTime(o.created_at)}</td>
                  <td>
                    <button type="button" className="btn btn-primary btn-sm" onClick={() => onReview(o.order_id)}>
                      Review Order
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
