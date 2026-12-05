import { useCallback, useEffect, useState } from "react";
import { api, buildQuery } from "../api/client";
import AppShell from "../components/AppShell";
import { useToast } from "../components/Toast";
import {
  Alert,
  EmptyState,
  IconButton,
  LoadingBlock,
  Modal,
  Spinner,
  StatusBadge,
} from "../components/ui";
import { formatDateTime } from "../lib/format";

const PAGE_LIMIT = 50;

export default function AuditLogsPage() {
  const toast = useToast();
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filters, setFilters] = useState({
    action: "",
    outcome: "",
    entity_type: "",
    entity_id: "",
    start: "",
    end: "",
  });
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState(null);
  const [verifying, setVerifying] = useState(false);
  const [chainResult, setChainResult] = useState(null);

  const load = useCallback(async (currentFilters = filters, currentOffset = offset) => {
    setLoading(true);
    setError("");
    try {
      const qs = buildQuery({
        action: currentFilters.action.trim(),
        outcome: currentFilters.outcome,
        entity_type: currentFilters.entity_type.trim(),
        entity_id: currentFilters.entity_id.trim(),
        start: currentFilters.start ? new Date(currentFilters.start).toISOString() : "",
        end: currentFilters.end ? new Date(currentFilters.end).toISOString() : "",
        offset: currentOffset,
        limit: PAGE_LIMIT,
      });
      const data = await api(`/audit-logs${qs}`);
      setLogs(Array.isArray(data) ? data : []);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [filters, offset]);

  useEffect(() => {
    load(filters, offset);
  }, [offset]); // eslint-disable-line react-hooks/exhaustive-deps

  async function verifyChain() {
    setVerifying(true);
    setError("");
    try {
      const res = await api("/audit-logs/verify");
      setChainResult(res);
      if (res.ok) toast.success(`Audit hash chain verified (${res.rows_checked} rows checked).`);
      else toast.error(`Hash chain verification failed at row #${res.first_bad_id}.`);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setVerifying(false);
    }
  }

  function applyFilters(event) {
    event.preventDefault();
    setOffset(0);
    load(filters, 0);
  }

  function clearFilters() {
    const empty = { action: "", outcome: "", entity_type: "", entity_id: "", start: "", end: "" };
    setFilters(empty);
    setOffset(0);
    load(empty, 0);
  }

  return (
    <AppShell
      title="Audit Logs"
      subtitle="Administration / Tamper-Evident Activity Trail"
      actions={
        <>
          <button type="button" className="btn btn-light" onClick={() => load(filters, offset)} disabled={loading}>
            <i className="bi bi-arrow-clockwise" aria-hidden="true" /> Refresh
          </button>
          <button type="button" className="btn btn-primary" onClick={verifyChain} disabled={verifying}>
            {verifying ? <Spinner small /> : <i className="bi bi-shield-check" aria-hidden="true" />} Verify Hash Chain
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>

      {chainResult && (
        <Alert type={chainResult.ok ? "success" : "danger"} onClose={() => setChainResult(null)}>
          {chainResult.ok
            ? `Hash chain intact: ${chainResult.rows_checked} audit log rows verified without tampering.`
            : `Hash chain mismatch detected! Checked ${chainResult.rows_checked} rows; first invalid entry ID: #${chainResult.first_bad_id}.`}
        </Alert>
      )}

      <section className="card">
        <form className="toolbar" onSubmit={applyFilters}>
          <input
            className="input"
            style={{ flex: "1 1 170px" }}
            placeholder="Action (e.g. AUTH_LOGIN)"
            aria-label="Filter by action"
            value={filters.action}
            onChange={(e) => setFilters((f) => ({ ...f, action: e.target.value }))}
          />
          <select
            className="select"
            aria-label="Filter by outcome"
            value={filters.outcome}
            onChange={(e) => setFilters((f) => ({ ...f, outcome: e.target.value }))}
          >
            <option value="">All outcomes</option>
            <option value="success">success</option>
            <option value="failure">failure</option>
            <option value="denied">denied</option>
          </select>
          <input
            className="input"
            style={{ flex: "1 1 140px" }}
            placeholder="Entity type"
            aria-label="Filter by entity type"
            value={filters.entity_type}
            onChange={(e) => setFilters((f) => ({ ...f, entity_type: e.target.value }))}
          />
          <input
            className="input"
            style={{ flex: "0 1 140px" }}
            placeholder="Entity ID"
            aria-label="Filter by entity ID"
            value={filters.entity_id}
            onChange={(e) => setFilters((f) => ({ ...f, entity_id: e.target.value }))}
          />
          <input
            type="datetime-local"
            className="input"
            style={{ flex: "0 1 190px" }}
            aria-label="Start date"
            value={filters.start}
            onChange={(e) => setFilters((f) => ({ ...f, start: e.target.value }))}
          />
          <input
            type="datetime-local"
            className="input"
            style={{ flex: "0 1 190px" }}
            aria-label="End date"
            value={filters.end}
            onChange={(e) => setFilters((f) => ({ ...f, end: e.target.value }))}
          />
          <button type="submit" className="btn btn-primary btn-sm">Apply</button>
          <button type="button" className="btn btn-light btn-sm" onClick={clearFilters}>Clear</button>
        </form>

        {loading ? (
          <LoadingBlock text="Loading audit logs..." />
        ) : logs.length === 0 ? (
          <EmptyState icon="bi-shield-check" title="No audit logs found">
            Try clearing or broadening your filters.
          </EmptyState>
        ) : (
          <div className="table-wrap" role="region" aria-label="Audit logs" tabIndex={0}>
            <table aria-label="Audit logs">
              <thead>
                <tr>
                  <th scope="col">Time</th>
                  <th scope="col">Actor</th>
                  <th scope="col">Action</th>
                  <th scope="col">Outcome</th>
                  <th scope="col">Entity</th>
                  <th scope="col">IP</th>
                  <th scope="col">Details</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((row) => (
                  <tr key={row.id}>
                    <td>{formatDateTime(row.occurred_at)}</td>
                    <td>
                      <span className="cell-strong">{row.actor_username || "System"}</span>
                      <span className="cell-sub">{row.actor_role || "—"}</span>
                    </td>
                    <td className="cell-strong">{row.action}</td>
                    <td><StatusBadge value={row.outcome} /></td>
                    <td>
                      {row.entity_type ? (
                        <>
                          <span>{row.entity_type}</span>
                          {row.entity_id && <span className="cell-sub">#{row.entity_id}</span>}
                        </>
                      ) : "—"}
                    </td>
                    <td>{row.ip_address || "—"}</td>
                    <td>
                      <IconButton icon="bi-eye" title="Inspect log entry" onClick={() => setSelected(row)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="table-footer">
          <span>Showing {logs.length} record(s) from offset {offset}</span>
          <div className="pager">
            <button
              type="button"
              className="btn btn-light btn-sm"
              disabled={offset === 0 || loading}
              onClick={() => setOffset((o) => Math.max(0, o - PAGE_LIMIT))}
            >
              <i className="bi bi-chevron-left" /> Previous
            </button>
            <button
              type="button"
              className="btn btn-light btn-sm"
              disabled={logs.length < PAGE_LIMIT || loading}
              onClick={() => setOffset((o) => o + PAGE_LIMIT)}
            >
              Next <i className="bi bi-chevron-right" />
            </button>
          </div>
        </div>
      </section>

      {selected && (
        <Modal
          title={`Audit Log #${selected.id}`}
          subtitle={formatDateTime(selected.occurred_at)}
          onClose={() => setSelected(null)}
          footer={<button type="button" className="btn btn-light" onClick={() => setSelected(null)}>Close</button>}
        >
          <dl className="detail-list">
            <div><dt>Action</dt><dd>{selected.action}</dd></div>
            <div><dt>Outcome</dt><dd><StatusBadge value={selected.outcome} /></dd></div>
            <div><dt>Actor</dt><dd>{selected.actor_username || "System"} ({selected.actor_role || "—"})</dd></div>
            <div><dt>Actor User ID</dt><dd>{selected.actor_user_id ?? "—"}</dd></div>
            <div><dt>Entity</dt><dd>{selected.entity_type || "—"} {selected.entity_id ? `#${selected.entity_id}` : ""}</dd></div>
            <div><dt>IP Address</dt><dd>{selected.ip_address || "—"}</dd></div>
          </dl>
          <div className="subcard">
            <strong style={{ display: "block", marginBottom: 6 }}>Structured Details</strong>
            <pre style={{ margin: 0, whiteSpace: "pre-wrap", fontSize: 12 }}>
              {selected.details ? JSON.stringify(selected.details, null, 2) : "No extra details recorded."}
            </pre>
          </div>
        </Modal>
      )}
    </AppShell>
  );
}

