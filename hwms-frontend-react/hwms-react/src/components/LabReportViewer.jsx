import { StatusBadge } from "./ui";
import { formatDateTime } from "../lib/format";

function FlagCell({ value }) {
  if (value === true) return <StatusBadge value="Abnormal" tone="danger" />;
  if (value === false) return <StatusBadge value="Normal" tone="success" />;
  return "—";
}

// Presentational laboratory report viewer.
//
// Renders the shared report header and per-test result tables. All data comes
// from the existing /laboratory/reports/{id} response shape; optional sections
// are enabled per page via props:
//   showOrderCode / showLastCorrected - extra detail-list rows
//   showNotes / resultHeader          - extra Results column / header label
//   specimenInfo                      - "Specimen: X · Sample: Y" vs "Sample: Y"
//   emptyResultsMessage               - shown instead of an empty table
//   banner                            - React node rendered after the header
//   canEdit + edits + onToggleEdit + onEditField - Pathologist correction
//     editing UI; the edit state itself remains owned by the page.
export default function LabReportViewer({
  report,
  showOrderCode = false,
  showLastCorrected = false,
  showNotes = false,
  resultHeader = "Result",
  specimenInfo = false,
  emptyResultsMessage,
  banner,
  canEdit = false,
  edits = {},
  onToggleEdit,
  onEditField,
}) {
  if (!report) return null;

  return (
    <>
      <dl className="detail-list">
        <div><dt>Report Code</dt><dd>{report.report_code}</dd></div>
        <div><dt>Status</dt><dd><StatusBadge value={report.status} /></dd></div>
        {showOrderCode && <div><dt>Order Code</dt><dd>{report.order_code}</dd></div>}
        <div><dt>Finalized At</dt><dd>{formatDateTime(report.finalized_at)}</dd></div>
        {showLastCorrected && <div><dt>Last Corrected</dt><dd>{formatDateTime(report.last_corrected_at)}</dd></div>}
      </dl>

      {banner}

      {(report.items || []).map((item) => {
        const results = item.results || [];
        return (
          <div key={item.item_id} className="subcard">
            <div className="card-head" style={{ marginBottom: 8 }}>
              <div>
                <strong>{item.test_code} — {item.test_name}</strong>
                <span className="cell-sub">
                  {specimenInfo
                    ? `Specimen: ${item.specimen_type} ${item.sample_code ? `· Sample: ${item.sample_code}` : ""}`
                    : `Sample: ${item.sample_code || "—"}`}
                </span>
              </div>
              <StatusBadge value={item.status} />
            </div>

            {results.length === 0 && emptyResultsMessage ? (
              <p className="cell-sub">{emptyResultsMessage}</p>
            ) : (
              <div className="table-wrap" role="region" aria-label={`Laboratory results for ${item.test_code}`} tabIndex={0}>
                <table className="table-compact" aria-label={`Laboratory results for ${item.test_code}`}>
                  <thead>
                    <tr>
                      <th scope="col">Analyte</th>
                      <th scope="col">{resultHeader}</th>
                      <th scope="col">Unit</th>
                      <th scope="col">Reference Range</th>
                      <th scope="col">Flag</th>
                      {showNotes && <th scope="col">Notes</th>}
                      {canEdit && <th scope="col" className="no-print">Correct</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {results.map((r) => {
                      const edit = edits[r.id];
                      return (
                        <tr key={r.id}>
                          <th scope="row" className="cell-strong">{r.analyte_name} <span className="cell-sub">{r.analyte_code}</span></th>
                          <td>
                            {edit ? (
                              <input
                                className="input"
                                value={edit.result_value}
                                onChange={(e) => onEditField?.(r.id, "result_value", e.target.value)}
                              />
                            ) : (
                              <strong>{r.result_value}</strong>
                            )}
                          </td>
                          <td>
                            {edit ? (
                              <input
                                className="input"
                                value={edit.unit}
                                onChange={(e) => onEditField?.(r.id, "unit", e.target.value)}
                              />
                            ) : (
                              r.unit || "—"
                            )}
                          </td>
                          <td>
                            {edit ? (
                              <input
                                className="input"
                                value={edit.reference_range}
                                onChange={(e) => onEditField?.(r.id, "reference_range", e.target.value)}
                              />
                            ) : (
                              r.reference_range || "—"
                            )}
                          </td>
                          <td>
                            {edit ? (
                              <select
                                className="select"
                                value={edit.abnormal_flag}
                                onChange={(e) => onEditField?.(r.id, "abnormal_flag", e.target.value)}
                              >
                                <option value="">Unspecified</option>
                                <option value="false">Normal</option>
                                <option value="true">Abnormal</option>
                              </select>
                            ) : (
                              <FlagCell value={r.abnormal_flag} />
                            )}
                          </td>
                          {showNotes && <td>{r.notes || "—"}</td>}
                          {canEdit && (
                            <td className="no-print">
                              <button type="button" className="btn btn-light btn-sm" onClick={() => onToggleEdit?.(r)}>
                                {edit ? "Undo" : "Edit"}
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}
