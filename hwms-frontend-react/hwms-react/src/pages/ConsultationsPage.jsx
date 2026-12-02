
import { useCallback, useEffect, useState } from "react";
import { api } from "../api/client";
import AppShell from "../components/AppShell";
import { useToast } from "../components/Toast";
import {
  Alert,
  ConfirmDialog,
  EmptyState,
  Field,
  LoadingBlock,
  Spinner,
  StatCard,
  StatusBadge,
} from "../components/ui";

const CLINICAL_FIELDS = [
  {
    name: "chief_complaint",
    label: "Chief complaint",
    placeholder: "What is the patient's main concern?",
  },
  {
    name: "history_of_present_illness",
    label: "History of present illness",
    placeholder: "Document the history of the current illness...",
  },
  {
    name: "examination_notes",
    label: "Examination notes",
    placeholder: "Record relevant examination findings...",
  },
  {
    name: "diagnosis",
    label: "Diagnosis",
    placeholder: "Enter the clinical diagnosis...",
  },
  {
    name: "treatment_plan",
    label: "Treatment plan",
    placeholder: "Document medication, procedures, and other treatment...",
  },
  {
    name: "follow_up_notes",
    label: "Follow-up notes",
    placeholder: "Document follow-up instructions...",
  },
];

const EMPTY_FORM = {
  chief_complaint: "",
  history_of_present_illness: "",
  examination_notes: "",
  diagnosis: "",
  treatment_plan: "",
  follow_up_notes: "",
};

function formatWaitingTime(minutes) {
  const value = Number(minutes || 0);

  if (value < 60) return `${value} min`;

  const hours = Math.floor(value / 60);
  const remaining = value % 60;

  return remaining ? `${hours} hr ${remaining} min` : `${hours} hr`;
}

export default function ConsultationsPage() {
  const toast = useToast();

  const [queue, setQueue] = useState([]);
  const [selectedVisit, setSelectedVisit] = useState(null);
  const [consultation, setConsultation] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);

  const [loadingQueue, setLoadingQueue] = useState(true);
  const [loadingConsultation, setLoadingConsultation] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [consultationError, setConsultationError] = useState("");
  const [confirmComplete, setConfirmComplete] = useState(false);
  const [completeBusy, setCompleteBusy] = useState(false);
  const [completeError, setCompleteError] = useState("");

  const loadQueue = useCallback(async () => {
    setError("");

    try {
      const data = await api("/doctor-queue");
      setQueue(Array.isArray(data) ? data : []);
    } catch (e) {
      if (!e.redirecting) setError(e.message || "Unable to load the Doctor queue.");
    } finally {
      setLoadingQueue(false);
    }
  }, []);

  useEffect(() => {
    loadQueue();
  }, [loadQueue]);

  const selectVisit = useCallback(async (visit) => {
    setSelectedVisit(visit);
    setConsultation(null);
    setForm(EMPTY_FORM);
    setConsultationError("");
    setLoadingConsultation(true);

    try {
      let data;

      try {
        data = await api(
          `/consultations/visits/${encodeURIComponent(visit.visit_id)}`
        );
      } catch (e) {
        if (e.status !== 404) throw e;

        // No consultation exists yet. Create its initial draft.
        data = await api(
          `/consultations/visits/${encodeURIComponent(visit.visit_id)}`,
          {
            method: "POST",
            body: {},
          }
        );
      }

      setConsultation(data);

      setForm({
        chief_complaint: data.chief_complaint || "",
        history_of_present_illness: data.history_of_present_illness || "",
        examination_notes: data.examination_notes || "",
        diagnosis: data.diagnosis || "",
        treatment_plan: data.treatment_plan || "",
        follow_up_notes: data.follow_up_notes || "",
      });
    } catch (e) {
      if (!e.redirecting) {
        setConsultationError(
          e.message || "Unable to open this consultation."
        );
      }
    } finally {
      setLoadingConsultation(false);
    }
  }, []);

  function updateField(name, value) {
    setForm((current) => ({
      ...current,
      [name]: value,
    }));
  }

  async function saveDraft(event) {
    event.preventDefault();

    if (!selectedVisit || !consultation) return;

    setSaving(true);
    setConsultationError("");

    try {
      const data = await api(
        `/consultations/visits/${encodeURIComponent(selectedVisit.visit_id)}`,
        {
          method: "PATCH",
          body: form,
        }
      );

      setConsultation(data);
      toast.success("Consultation draft saved successfully.");
    } catch (e) {
      if (!e.redirecting) {
        setConsultationError(e.message || "Unable to save the consultation.");
      }
    } finally {
      setSaving(false);
    }
  }

  async function completeConsultation() {
    if (!selectedVisit || !consultation) return;

    setCompleteBusy(true);
    setCompleteError("");

    try {
      // Save the latest form values before completing the consultation.
      const updated = await api(
        `/consultations/visits/${encodeURIComponent(selectedVisit.visit_id)}`,
        {
          method: "PATCH",
          body: form,
        }
      );

      setConsultation(updated);

      const completed = await api(
        `/consultations/visits/${encodeURIComponent(selectedVisit.visit_id)}/complete`,
        {
          method: "POST",
          body: {},
        }
      );

      setConsultation(completed);
      setConfirmComplete(false);
      toast.success("Consultation completed successfully.");

      setSelectedVisit(null);
      setConsultation(null);
      setForm(EMPTY_FORM);

      await loadQueue();
    } catch (e) {
      if (!e.redirecting) {
        setCompleteError(
          e.message || "Unable to complete the consultation."
        );
      }
    } finally {
      setCompleteBusy(false);
    }
  }

  const totalWaiting = queue.length;
  const emergencyWaiting = queue.filter(
    (item) => item.priority === "Emergency"
  ).length;
  const normalWaiting = queue.filter(
    (item) => item.priority === "Normal"
  ).length;

  return (
    <AppShell
      title="Doctor Consultations"
      subtitle="Review assigned patients and document clinical consultations"
      actions={
        <button
          type="button"
          className="btn btn-light"
          onClick={() => {
            setLoadingQueue(true);
            loadQueue();
          }}
          disabled={loadingQueue}
        >
          <i className="bi bi-arrow-clockwise" /> Refresh queue
        </button>
      }
    >
      <Alert>{error}</Alert>

      <div className="grid grid-stats">
        <StatCard
          icon="bi-people"
          label="Patients waiting"
          value={totalWaiting}
        />
        <StatCard
          icon="bi-exclamation-triangle"
          label="Emergency"
          value={emergencyWaiting}
        />
        <StatCard
          icon="bi-person"
          label="Normal priority"
          value={normalWaiting}
        />
      </div>

      <div
        className="grid"
        style={{
          gridTemplateColumns: "minmax(280px, 0.85fr) minmax(0, 1.7fr)",
          alignItems: "start",
          gap: 20,
        }}
      >
        <section className="card">
          <div className="card-header">
            <h2>My patient queue</h2>
            <span className="badge badge-info">{queue.length}</span>
          </div>

          {loadingQueue ? (
            <LoadingBlock text="Loading assigned patients..." />
          ) : queue.length === 0 ? (
            <EmptyState
              icon="bi-person-check"
              title="No patients waiting"
            >
              Patients assigned to you will appear here when they reach the
              consultation stage.
            </EmptyState>
          ) : (
            <div className="consultation-queue">
              {queue.map((visit) => {
                const active = selectedVisit?.visit_id === visit.visit_id;

                return (
                  <button
                    type="button"
                    key={visit.id}
                    className={`consultation-queue-item${active ? " active" : ""}`}
                    onClick={() => selectVisit(visit)}
                  >
                    <div className="consultation-queue-heading">
                      <strong>{visit.patient_name}</strong>
                      <StatusBadge value={visit.priority} />
                    </div>

                    <span className="cell-sub">
                      {visit.patient_business_id}
                    </span>

                    <div className="consultation-queue-meta">
                      <span>{visit.visit_id}</span>
                      <span>{formatWaitingTime(visit.waiting_minutes)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="card">
          {!selectedVisit ? (
            <EmptyState
              icon="bi-file-medical"
              title="Select a patient"
            >
              Choose a patient from your queue to open or start their
              consultation.
            </EmptyState>
          ) : loadingConsultation ? (
            <LoadingBlock text="Opening consultation..." />
          ) : consultationError ? (
            <Alert>{consultationError}</Alert>
          ) : consultation ? (
            <>
              <div className="consultation-header">
                <div>
                  <h2>{selectedVisit.patient_name}</h2>
                  <p className="cell-sub">
                    Patient ID: {selectedVisit.patient_business_id}
                    {" · "}
                    Visit ID: {selectedVisit.visit_id}
                  </p>
                </div>

                <StatusBadge value={consultation.status} />
              </div>

              {consultation.status === "Completed" ? (
                <Alert type="success">
                  This consultation has been completed and is read-only.
                </Alert>
              ) : (
                <Alert type="info">
                  Your changes are saved as a draft until you complete the
                  consultation.
                </Alert>
              )}

              <form onSubmit={saveDraft}>
                <div className="consultation-fields">
                  {CLINICAL_FIELDS.map((field) => (
                    <div className="full" key={field.name}>
                      <Field
                        label={field.label}
                        htmlFor={`consultation-${field.name}`}
                      >
                        <textarea
                          id={`consultation-${field.name}`}
                          className="textarea"
                          rows={field.name === "chief_complaint" ? 2 : 4}
                          maxLength={10000}
                          placeholder={field.placeholder}
                          value={form[field.name]}
                          disabled={
                            saving ||
                            consultation.status !== "Draft"
                          }
                          onChange={(event) =>
                            updateField(field.name, event.target.value)
                          }
                        />
                      </Field>
                    </div>
                  ))}
                </div>

                {consultation.status === "Draft" && (
                  <div className="consultation-actions">
                    <button
                      type="submit"
                      className="btn btn-light"
                      disabled={saving || completeBusy}
                    >
                      {saving ? <Spinner small /> : <i className="bi bi-save" />}
                      Save draft
                    </button>

                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={saving || completeBusy}
                      onClick={() => {
                        setCompleteError("");
                        setConfirmComplete(true);
                      }}
                    >
                      Complete consultation
                      <i className="bi bi-check2-circle" />
                    </button>
                  </div>
                )}
              </form>
            </>
          ) : (
            <EmptyState
              icon="bi-file-medical"
              title="Consultation unavailable"
            >
              Select another patient or refresh your queue.
            </EmptyState>
          )}
        </section>
      </div>

      {confirmComplete && (
        <ConfirmDialog
          title="Complete consultation?"
          message="This will permanently complete the consultation and change the visit status to Completed. You will no longer be able to edit the clinical notes."
          confirmLabel="Complete consultation"
          danger
          busy={completeBusy}
          error={completeError}
          onConfirm={completeConsultation}
          onCancel={() => {
            if (!completeBusy) {
              setConfirmComplete(false);
              setCompleteError("");
            }
          }}
        />
      )}
    </AppShell>
  );
}
