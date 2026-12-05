import { EmptyState, StatusBadge } from "../ui";
import { formatDateTime } from "../../lib/format";

export default function LabWorkQueue({
  queueItems,
  queueStatusFilter,
  onStatusFilterChange,
  isLabAssistant,
  isPathologist,
  selectedItemIds,
  onToggleSelect,
  selectedCount,
  onCollectSamples,
  onEnterResults,
  onInspectOrder,
}) {
  return (
    <section className="card">
      <div className="toolbar">
        <select
          className="select"
          aria-label="Filter queue status"
          value={queueStatusFilter}
          onChange={(e) => onStatusFilterChange(e.target.value)}
        >
          <option value="">All active statuses</option>
          {isLabAssistant ? (
            <>
              <option value="Ordered">Ordered</option>
              <option value="Specimen Collected">Specimen Collected</option>
              <option value="Reverification Requested">Reverification Requested</option>
            </>
          ) : (
            <>
              <option value="Pending Verification">Pending Verification</option>
              <option value="Reverification Requested">Reverification Requested</option>
            </>
          )}
        </select>
        {isLabAssistant && selectedCount > 0 && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={onCollectSamples}
          >
            <i className="bi bi-eyedropper" /> Collect Sample ({selectedCount})
          </button>
        )}
      </div>

      {queueItems.length === 0 ? (
        <EmptyState icon="bi-eyedropper" title="No laboratory items waiting">
          Items matching the selected status will appear here.
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                {isLabAssistant && <th>Select</th>}
                <th>Order / Visit</th>
                <th>Patient</th>
                <th>Test</th>
                <th>Specimen</th>
                <th>Sample</th>
                <th>Status</th>
                <th>Ordered</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {queueItems.map((item) => {
                const canSelectForSample = isLabAssistant && item.status === "Ordered";
                const canEnterResults =
                  isLabAssistant &&
                  ["Specimen Collected", "Reverification Requested"].includes(item.status);
                return (
                  <tr key={item.item_id}>
                    {isLabAssistant && (
                      <td>
                        {canSelectForSample ? (
                          <input
                            type="checkbox"
                            aria-label={`Select ${item.test_code}`}
                            checked={selectedItemIds.includes(item.item_id)}
                            onChange={() => onToggleSelect(item.item_id)}
                          />
                        ) : "—"}
                      </td>
                    )}
                    <td>
                      <span className="cell-strong">{item.order_code}</span>
                      <span className="cell-sub">{item.visit_id}</span>
                    </td>
                    <td>
                      <span className="cell-strong">{item.patient_name}</span>
                      <span className="cell-sub">{item.patient_id}</span>
                    </td>
                    <td>
                      <span className="cell-strong">{item.test_code}</span>
                      <span className="cell-sub">{item.test_name}</span>
                    </td>
                    <td>{item.specimen_type}</td>
                    <td>{item.sample_code || "—"}</td>
                    <td><StatusBadge value={item.status} /></td>
                    <td>{formatDateTime(item.ordered_at)}</td>
                    <td>
                      {canEnterResults ? (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => onEnterResults(item)}
                        >
                          {item.status === "Reverification Requested" ? "Re-enter Results" : "Enter Results"}
                        </button>
                      ) : isPathologist ? (
                        <button
                          type="button"
                          className="btn btn-light btn-sm"
                          onClick={() => onInspectOrder(item.order_id)}
                        >
                          Inspect Order
                        </button>
                      ) : (
                        <span className="cell-sub">Check box to collect</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
