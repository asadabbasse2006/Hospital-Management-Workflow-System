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
        <div className="table-wrap" role="region" aria-label="Visits in Lab Tests Stage" tabIndex={0}>
          <table aria-label="Visits in Lab Tests Stage">
            <thead><tr><th scope="col">Visit ID</th><th scope="col">Patient</th><th scope="col">Priority</th><th scope="col">Status</th><th scope="col">Created</th><th scope="col">Action</th></tr></thead>
            <tbody>
              {labVisits.map((v) => (
                <tr key={v.visit_id}>
                  <th scope="row" className="cell-strong">{v.visit_id}</th>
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
