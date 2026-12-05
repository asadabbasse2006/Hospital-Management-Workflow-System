import { useCallback, useEffect, useState } from "react";
import { api } from "../../api/client";
import { useToast } from "../Toast";
import LabReportViewer from "../LabReportViewer";
import { ROLES } from "../../config";
import { Alert, Field, LoadingBlock, Modal, Spinner, StatusBadge } from "../ui";
import { formatDateTime } from "../../lib/format";

export default function ReportAndCorrectionModal({ reportId, correction, userRole, onClose, onChanged }) {
  const toast = useToast();
  const [report, setReport] = useState(null);
  const [revisions, setRevisions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [comment, setComment] = useState("");
  const [commentBusy, setCommentBusy] = useState(false);

  // Pathologist correction state
  const [edits, setEdits] = useState({});
  const [resolutionNote, setResolutionNote] = useState("");
  const [rejectNote, setRejectNote] = useState("");
  const [corrBusy, setCorrBusy] = useState(false);

  // Doctor correction request state
  const [reqReason, setReqReason] = useState("");

  const isPathologist = userRole === ROLES.PATHOLOGIST;
  const isDoctor = userRole === ROLES.DOCTOR;

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [rep, revs] = await Promise.all([
        api(`/laboratory/reports/${reportId}`),
        isPathologist ? api(`/laboratory/reports/${reportId}/revisions`).catch(() => []) : Promise.resolve([]),
      ]);
      setReport(rep);
      setRevisions(Array.isArray(revs) ? revs : []);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [reportId, isPathologist]);

  useEffect(() => {
    load();
  }, [load]);

  function toggleEditResult(r) {
    setEdits((prev) => {
      const next = { ...prev };
      if (next[r.id]) {
        delete next[r.id];
      } else {
        next[r.id] = {
          result_id: r.id,
          result_value: r.result_value,
          unit: r.unit || "",
          reference_range: r.reference_range || "",
          abnormal_flag: r.abnormal_flag === true ? "true" : r.abnormal_flag === false ? "false" : "",
          notes: r.notes || "",
        };
      }
      return next;
    });
  }

  function editResultField(resultId, field, value) {
    setEdits((prev) => ({ ...prev, [resultId]: { ...prev[resultId], [field]: value } }));
  }

  async function addComment(event) {
    event.preventDefault();
    if (!comment.trim()) return;
    setCommentBusy(true);
    setError("");
    try {
      const updated = await api(`/laboratory/reports/${reportId}/comments`, {
        method: "POST",
        body: { comment: comment.trim() },
      });
      setReport(updated);
      setComment("");
      toast.success("Comment added.");
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setCommentBusy(false);
    }
  }

  async function submitCompleteCorrection(event) {
    event.preventDefault();
    const list = Object.values(edits);
    if (list.length === 0) return setError("Select at least one result row to correct.");
    for (const c of list) {
      if (!c.result_value.trim()) return setError("Corrected result value cannot be blank.");
    }
    setCorrBusy(true);
    setError("");
    try {
      await api(`/laboratory/corrections/${correction.correction_id}/complete`, {
        method: "POST",
        body: {
          corrections: list.map((c) => ({
            result_id: c.result_id,
            result_value: c.result_value.trim(),
            unit: c.unit.trim() || null,
            reference_range: c.reference_range.trim() || null,
            abnormal_flag: c.abnormal_flag === "true" ? true : c.abnormal_flag === "false" ? false : null,
            notes: c.notes.trim() || null,
          })),
          resolution_note: resolutionNote.trim() || null,
        },
      });
      toast.success("Correction completed and report updated.");
      await onChanged?.();
      onClose();
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setCorrBusy(false);
    }
  }

  async function submitRejectCorrection(event) {
    event.preventDefault();
    if (rejectNote.trim().length < 3) return setError("Provide a rejection note (at least 3 characters).");
    setCorrBusy(true);
    setError("");
    try {
      await api(`/laboratory/corrections/${correction.correction_id}/reject`, {
        method: "POST",
        body: { resolution_note: rejectNote.trim() },
      });
      toast.info("Correction request rejected.");
      await onChanged?.();
      onClose();
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setCorrBusy(false);
    }
  }

  async function submitDoctorCorrectionRequest(event) {
    event.preventDefault();
    if (reqReason.trim().length < 3) return setError("Describe what needs correcting (at least 3 characters).");
    setCorrBusy(true);
    setError("");
    try {
      await api(`/laboratory/reports/${reportId}/corrections`, {
        method: "POST",
        body: { reason: reqReason.trim() },
      });
      setReqReason("");
      toast.success("Correction request submitted.");
      await load();
      await onChanged?.();
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setCorrBusy(false);
    }
  }

  return (
    <Modal
      title={report ? `Report ${report.report_code}` : "Laboratory Report"}
      subtitle={report ? `${report.patient_name} (${report.patient_id}) · Visit ${report.visit_id}` : ""}
      size="xl"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={() => window.print()}>
            <i className="bi bi-printer" /> Print Report
          </button>
          <button type="button" className="btn btn-primary" onClick={onClose}>Close</button>
        </>
      }
    >
      <Alert>{error}</Alert>
      {loading ? (
        <LoadingBlock text="Loading report..." />
      ) : report && (
        <>
          <LabReportViewer
            report={report}
            showLastCorrected
            banner={
              correction && (
                <Alert type="warning">
                  Correction Request #{correction.correction_id} ({correction.status}): &ldquo;{correction.reason}&rdquo;
                </Alert>
              )
            }
            canEdit={isPathologist && correction?.status === "Requested"}
            edits={edits}
            onToggleEdit={toggleEditResult}
            onEditField={editResultField}
          />

          {isPathologist && correction?.status === "Requested" && (
            <div className="grid-2 no-print">
              <form className="subcard" onSubmit={submitCompleteCorrection}>
                <h3 className="section-title" style={{ marginBottom: 8 }}>Complete Correction</h3>
                <Field label="Resolution note (optional)" htmlFor="corr-res-note">
                  <input id="corr-res-note" className="input" value={resolutionNote} onChange={(e) => setResolutionNote(e.target.value)} />
                </Field>
                <button type="submit" className="btn btn-primary btn-sm" disabled={corrBusy || Object.keys(edits).length === 0}>
                  {corrBusy && <Spinner small />} Save &amp; Complete Correction
                </button>
              </form>

              <form className="subcard" onSubmit={submitRejectCorrection}>
                <h3 className="section-title" style={{ marginBottom: 8 }}>Reject Correction</h3>
                <Field label="Rejection reason" htmlFor="corr-rej-note" required>
                  <input id="corr-rej-note" className="input" value={rejectNote} onChange={(e) => setRejectNote(e.target.value)} />
                </Field>
                <button type="submit" className="btn btn-danger btn-sm" disabled={corrBusy}>
                  {corrBusy && <Spinner small />} Reject Request
                </button>
              </form>
            </div>
          )}

          {isPathologist && revisions.length > 0 && (
            <div className="subcard">
              <h3 className="section-title" style={{ marginBottom: 8 }}>Result Revision History</h3>
              <div className="timeline">
                {revisions.map((rev) => (
                  <div key={rev.id} className="timeline-item">
                    <div>
                      <strong>Result #{rev.result_id} (Correction #{rev.correction_id})</strong>
                      <span className="cell-sub">{rev.previous_value} &rarr; {rev.new_value}</span>
                    </div>
                    <span className="cell-sub">{formatDateTime(rev.changed_at)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="subcard no-print">
            <h3 className="section-title" style={{ marginBottom: 8 }}>Report Comments ({report.comments.length})</h3>
            {report.comments.length > 0 && (
              <div className="timeline" style={{ marginBottom: 10 }}>
                {report.comments.map((c) => (
                  <div key={c.id} className="timeline-item">
                    <div>
                      <strong>{c.author_role} #{c.author_user_id}</strong>
                      <p>{c.comment}</p>
                    </div>
                    <span className="cell-sub">{formatDateTime(c.created_at)}</span>
                  </div>
                ))}
              </div>
            )}
            <form onSubmit={addComment} style={{ display: "flex", gap: 8 }}>
              <input className="input" placeholder="Add report comment..." value={comment} onChange={(e) => setComment(e.target.value)} />
              <button type="submit" className="btn btn-light" disabled={commentBusy || !comment.trim()}>Add</button>
            </form>
          </div>

          {isDoctor && report.status === "Finalized" && !report.open_correction && (
            <form className="subcard no-print" onSubmit={submitDoctorCorrectionRequest}>
              <h3 className="section-title" style={{ marginBottom: 6 }}>Request Correction</h3>
              <div style={{ display: "flex", gap: 8 }}>
                <input className="input" placeholder="Describe discrepancy for Pathologist..." value={reqReason} onChange={(e) => setReqReason(e.target.value)} />
                <button type="submit" className="btn btn-danger btn-sm" disabled={corrBusy}>Request Correction</button>
              </div>
            </form>
          )}
        </>
      )}
    </Modal>
  );
}
