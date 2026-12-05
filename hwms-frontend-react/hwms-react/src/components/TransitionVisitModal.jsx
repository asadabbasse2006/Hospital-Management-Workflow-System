import { useId, useState } from "react";
import { Alert, Field, Modal, Spinner } from "./ui";

// Shared visit stage-transition dialog.
//
// Two modes:
//   - targets=[...]: renders a target-status select (Patients, Visits pages).
//   - fixedTarget="X": no select; confirms a single destination (Consultations).
//
// The page owns the API call: onConfirm receives { status, reason } (reason is
// already trimmed or null) and must perform the request(s), throwing on failure.
// onSuccess runs after onConfirm resolves so the page can close, toast, reload.
export default function TransitionVisitModal({
  visit,
  targets,
  fixedTarget,
  onClose,
  onConfirm,
  onSuccess,
  title = "Update visit status",
  subtitle,
  confirmLabel = "Update status",
  targetLabel = "Target status",
  reasonLabel = "Reason (optional)",
  reasonPlaceholder,
  reasonRows,
  emptyMessage = "Select a target status.",
  size = "sm",
}) {
  const formId = useId();
  const [selected, setSelected] = useState(targets?.[0] || fixedTarget || "");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const status = fixedTarget || selected;
  const defaultSubtitle = visit ? `Visit ${visit.visit_id} · Current: ${visit.status}` : null;

  async function submit(event) {
    event.preventDefault();
    if (!status) return setError(emptyMessage);
    setBusy(true);
    setError("");
    const payload = { status, reason: reason.trim() || null };
    try {
      await onConfirm(payload);
      await onSuccess?.(payload);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={title}
      subtitle={subtitle ?? defaultSubtitle}
      size={size}
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form={formId} className="btn btn-primary" disabled={busy}>
            {busy && <Spinner small />} {confirmLabel}
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <form id={formId} onSubmit={submit} noValidate>
        {!fixedTarget && (
          <Field label={targetLabel} htmlFor={`${formId}-status`} required>
            <select
              id={`${formId}-status`}
              className="select"
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
            >
              {(targets || []).map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
        )}
        <Field label={reasonLabel} htmlFor={`${formId}-reason`}>
          <textarea
            id={`${formId}-reason`}
            className="textarea"
            rows={reasonRows}
            placeholder={reasonPlaceholder}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
        </Field>
      </form>
    </Modal>
  );
}
