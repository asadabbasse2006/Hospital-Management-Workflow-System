import { EmptyState, IconButton, StatusBadge } from "../ui";
import { formatCurrency } from "../../lib/format";

export default function LabTestCatalog({ tests, onEdit }) {
  return (
    <section className="card">
      {tests.length === 0 ? (
        <EmptyState icon="bi-journal-text" title="No tests in catalog">
          Add laboratory tests so doctors can order them.
        </EmptyState>
      ) : (
        <div className="table-wrap" role="region" aria-label="Laboratory test catalog" tabIndex={0}>
          <table aria-label="Laboratory test catalog">
            <thead>
              <tr>
                <th scope="col">Code</th>
                <th scope="col">Test Name</th>
                <th scope="col">Category</th>
                <th scope="col">Specimen</th>
                <th scope="col">Dept ID</th>
                <th scope="col">Fee</th>
                <th scope="col">TAT</th>
                <th scope="col">Status</th>
                <th scope="col">Action</th>
              </tr>
            </thead>
            <tbody>
              {tests.map((t) => (
                <tr key={t.id}>
                  <th scope="row" className="cell-strong">{t.code}</th>
                  <td>{t.name}</td>
                  <td>{t.category || "—"}</td>
                  <td>{t.specimen_type}</td>
                  <td>{t.department_id ? `#${t.department_id}` : "—"}</td>
                  <td>{formatCurrency(t.fee)}</td>
                  <td>{t.estimated_tat_minutes ? `${t.estimated_tat_minutes} min` : "—"}</td>
                  <td><StatusBadge value={t.is_active ? "Active" : "Inactive"} /></td>
                  <td>
                    <IconButton icon="bi-pencil" title="Edit test" onClick={() => onEdit(t)} />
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
