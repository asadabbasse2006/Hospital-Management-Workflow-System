import { EmptyState, StatusBadge } from "../ui";
import { formatDateTime } from "../../lib/format";

export default function LabCorrectionsTable({ corrections, corrFilter, onCorrFilterChange, isPathologist, onOpen }) {
  return (
    <section className="card">
      <div className="toolbar">
        <select
          className="select"
          aria-label="Filter correction status"
          value={corrFilter}
          onChange={(e) => onCorrFilterChange(e.target.value)}
        >
          <option value="">{isPathologist ? "Default (Requested)" : "All statuses"}</option>
          <option value="Requested">Requested</option>
          <option value="Completed">Completed</option>
          <option value="Rejected">Rejected</option>
        </select>
      </div>
      {corrections.length === 0 ? (
        <EmptyState icon="bi-check2-square" title="No correction requests">
          There are no report correction requests matching this filter.
        </EmptyState>
      ) : (
        <div className="table-wrap" role="region" aria-label="Laboratory report corrections" tabIndex={0}>
          <table aria-label="Laboratory report corrections">
            <thead>
              <tr>
                <th scope="col">Report #</th>
                <th scope="col">Order #</th>
                <th scope="col">Reason</th>
                <th scope="col">Status</th>
                <th scope="col">Requested</th>
                <th scope="col">Resolution</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {corrections.map((c) => (
                <tr key={c.correction_id}>
                  <th scope="row" className="cell-strong">{c.report_code}</th>
                  <td>{c.order_code}</td>
                  <td>{c.reason}</td>
                  <td><StatusBadge value={c.status} /></td>
                  <td>{formatDateTime(c.requested_at)}</td>
                  <td>{c.resolution_note || "—"}</td>
                  <td>
                    <button
                      type="button"
                      className="btn btn-light btn-sm"
                      onClick={() => onOpen(c)}
                    >
                      {isPathologist && c.status === "Requested" ? "Handle Correction" : "Open Report"}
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
