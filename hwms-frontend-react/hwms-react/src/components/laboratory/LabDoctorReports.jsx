import { EmptyState, StatusBadge } from "../ui";
import { formatDateTime } from "../../lib/format";

export default function LabDoctorReports({ doctorVisits, selectedDocVisitId, onVisitChange, docOrders, docReports, onViewReport }) {
  return (
    <section className="card">
      <div className="toolbar">
        <select
          className="select"
          style={{ flex: "1 1 300px" }}
          aria-label="Select visit"
          value={selectedDocVisitId}
          onChange={(e) => onVisitChange(e.target.value)}
        >
          <option value="">Select a visit...</option>
          {doctorVisits.map((v) => (
            <option key={v.visit_id} value={v.visit_id}>
              {v.visit_id} — {v.patient_name} ({v.status})
            </option>
          ))}
        </select>
      </div>

      {!selectedDocVisitId ? (
        <EmptyState icon="bi-file-earmark-medical" title="Select a visit">
          Choose one of your visits to inspect its laboratory orders and finalized reports.
        </EmptyState>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div>
            <h3 className="section-title" style={{ marginBottom: 8 }}>Finalized Reports ({docReports.length})</h3>
            {docReports.length === 0 ? (
              <p className="cell-sub">No finalized laboratory reports for this visit yet.</p>
            ) : (
              <div className="table-wrap" role="region" aria-label="Finalized laboratory reports" tabIndex={0}>
                <table className="table-compact" aria-label="Finalized laboratory reports">
                  <thead><tr><th scope="col">Report #</th><th scope="col">Order #</th><th scope="col">Tests</th><th scope="col">Status</th><th scope="col">Finalized</th><th scope="col">Action</th></tr></thead>
                  <tbody>
                    {docReports.map((r) => (
                      <tr key={r.report_id}>
                        <th scope="row" className="cell-strong">{r.report_code}</th>
                        <td>{r.order_code}</td>
                        <td>{r.test_count}</td>
                        <td><StatusBadge value={r.status} /></td>
                        <td>{formatDateTime(r.finalized_at)}</td>
                        <td>
                          <button type="button" className="btn btn-primary btn-sm" onClick={() => onViewReport({ reportId: r.report_id, correction: null })}>
                            View Report
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div>
            <h3 className="section-title" style={{ marginBottom: 8 }}>Orders ({docOrders.length})</h3>
            {docOrders.length === 0 ? (
              <p className="cell-sub">No laboratory orders for this visit.</p>
            ) : (
              docOrders.map((o) => (
                <div key={o.order_id} className="subcard" style={{ marginBottom: 10 }}>
                  <div className="card-head" style={{ marginBottom: 8 }}>
                    <strong>{o.order_code} · {formatDateTime(o.created_at)}</strong>
                    {o.report_id && (
                      <button type="button" className="btn btn-light btn-sm" onClick={() => onViewReport({ reportId: o.report_id, correction: null })}>
                        Open {o.report_code}
                      </button>
                    )}
                  </div>
                  <div className="table-wrap" role="region" aria-label={`Laboratory tests for order ${o.order_code}`} tabIndex={0}>
                    <table className="table-compact" aria-label={`Laboratory tests for order ${o.order_code}`}>
                      <thead><tr><th scope="col">Code</th><th scope="col">Test</th><th scope="col">Status</th><th scope="col">Sample</th></tr></thead>
                      <tbody>
                        {o.items.map((item) => (
                          <tr key={item.item_id}>
                            <th scope="row" className="cell-strong">{item.test_code}</th>
                            <td>{item.test_name}</td>
                            <td><StatusBadge value={item.status} /></td>
                            <td>{item.sample_code || "—"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </section>
  );
}
