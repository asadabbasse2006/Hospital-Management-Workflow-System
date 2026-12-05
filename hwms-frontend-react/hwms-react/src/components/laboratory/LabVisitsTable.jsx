import { EmptyState, StatusBadge } from "../ui";
import { formatDateTime } from "../../lib/format";

export default function LabVisitsTable({ labVisits, onReturn }) {
  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h2>Visits in Lab Tests Stage</h2>
          <p>Return visits to With Doctor once laboratory processing is complete.</p>
        </div>
      </div>
      {labVisits.length === 0 ? (
        <EmptyState icon="bi-clipboard2-pulse" title="No visits waiting in Lab Tests">
          Visits sent to Lab Tests by a doctor will appear here.
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Visit ID</th><th>Patient</th><th>Priority</th><th>Status</th><th>Created</th><th>Action</th></tr></thead>
            <tbody>
              {labVisits.map((v) => (
                <tr key={v.visit_id}>
                  <td className="cell-strong">{v.visit_id}</td>
                  <td><span className="cell-strong">{v.patient_name}</span><span className="cell-sub">{v.patient_business_id}</span></td>
                  <td><StatusBadge value={v.priority} /></td>
                  <td><StatusBadge value={v.status} /></td>
                  <td>{formatDateTime(v.created_at)}</td>
                  <td>
                    <button type="button" className="btn btn-light btn-sm" onClick={() => onReturn(v)}>
                      <i className="bi bi-arrow-left-right" /> Return to Doctor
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
