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
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Test Name</th>
                <th>Category</th>
                <th>Specimen</th>
                <th>Dept ID</th>
                <th>Fee</th>
                <th>TAT</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {tests.map((t) => (
                <tr key={t.id}>
                  <td className="cell-strong">{t.code}</td>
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
