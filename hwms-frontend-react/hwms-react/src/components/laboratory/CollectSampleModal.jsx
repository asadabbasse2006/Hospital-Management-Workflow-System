import { useState } from "react";
import { api } from "../../api/client";
import { Alert, Field, Modal, Spinner } from "../ui";

export default function CollectSampleModal({ selectedItems, onClose, onSaved }) {
  const uniqueTypes = [...new Set(selectedItems.map((i) => i.specimen_type))];
  const [specimenType, setSpecimenType] = useState(uniqueTypes.length === 1 ? uniqueTypes[0] : "");
  const [notes, setNotes] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setError("");
    if (uniqueTypes.length > 1 && !specimenType.trim()) {
      return setError("Selected tests have different specimen types. Specify a shared specimen type or collect them separately.");
    }
    setBusy(true);
    try {
      const sample = await api("/laboratory/samples", {
        method: "POST",
        body: {
          item_ids: selectedItems.map((i) => i.item_id),
          specimen_type: specimenType.trim() || null,
          notes: notes.trim() || null,
        },
      });
      await onSaved(`Sample ${sample.sample_code} collected for ${sample.item_ids.length} test(s).`);
    } catch (e) {
      if (!e.redirecting) setError(e.message);
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Collect Specimen"
      subtitle={`${selectedItems.length} test item(s) · Visit ${selectedItems[0]?.visit_id}`}
      size="md"
      onClose={onClose}
      busy={busy}
      footer={
        <>
          <button type="button" className="btn btn-light" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" form="collect-sample-form" className="btn btn-primary" disabled={busy}>
            {busy && <Spinner small />} Confirm Collection
          </button>
        </>
      }
    >
      <Alert>{error}</Alert>
      <div className="subcard">
        <strong>Tests included:</strong>
        <ul style={{ margin: "6px 0 0 18px", padding: 0 }}>
          {selectedItems.map((i) => (
            <li key={i.item_id}>{i.test_code} — {i.test_name} ({i.specimen_type})</li>
          ))}
        </ul>
      </div>
      <form id="collect-sample-form" onSubmit={submit}>
        <Field label="Specimen Type" htmlFor="smp-type" hint={uniqueTypes.length > 1 ? "Required when combining different specimen types." : "Pre-filled from test definition."}>
          <input id="smp-type" className="input" value={specimenType} onChange={(e) => setSpecimenType(e.target.value)} />
        </Field>
        <Field label="Collection Notes (optional)" htmlFor="smp-notes">
          <textarea id="smp-notes" className="textarea" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}
