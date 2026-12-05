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
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Report #</th>
                <th>Order #</th>
                <th>Reason</th>
                <th>Status</th>
                <th>Requested</th>
                <th>Resolution</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {corrections.map((c) => (
                <tr key={c.correction_id}>
                  <td className="cell-strong">{c.report_code}</td>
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
