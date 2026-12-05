import { useCallback, useEffect, useMemo, useState } from "react";
import { api, buildQuery, fetchAll } from "../api/client";
import { getApiReference, getReference, invalidateReference } from "../lib/referenceCache";
import { useAuth } from "../auth/AuthContext";
import AppShell from "../components/AppShell";
import CollectSampleModal from "../components/laboratory/CollectSampleModal";
import LabCorrectionsTable from "../components/laboratory/LabCorrectionsTable";
import LabDoctorReports from "../components/laboratory/LabDoctorReports";
import LabTestCatalog from "../components/laboratory/LabTestCatalog";
import LabTestFormModal from "../components/laboratory/LabTestFormModal";
import LabVerificationQueue from "../components/laboratory/LabVerificationQueue";
import LabVisitsTable from "../components/laboratory/LabVisitsTable";
import LabWorkQueue from "../components/laboratory/LabWorkQueue";
import ReportAndCorrectionModal from "../components/laboratory/ReportAndCorrectionModal";
import ResultEntryModal from "../components/laboratory/ResultEntryModal";
import VerifyOrderModal from "../components/laboratory/VerifyOrderModal";
import { useToast } from "../components/Toast";
import { Alert, ConfirmDialog, LoadingBlock, StatCard, TabPanel, Tabs } from "../components/ui";
import { ROLES } from "../config";

export default function LaboratoryPage() {
  const { user } = useAuth();
  const toast = useToast();

  const isLabAssistant = user.role === ROLES.LAB_ASSISTANT;
  const isPathologist = user.role === ROLES.PATHOLOGIST;
  const isDoctor = user.role === ROLES.DOCTOR;
  const isAdmin = user.role === ROLES.ADMIN;

  const defaultTab = isLabAssistant
    ? "queue"
    : isPathologist
      ? "verification"
      : isDoctor
        ? "doctor-reports"
        : "catalog";

  const [tab, setTab] = useState(defaultTab);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Shared / role datasets
  const [queueItems, setQueueItems] = useState([]);
  const [queueStatusFilter, setQueueStatusFilter] = useState("");
  const [selectedItemIds, setSelectedItemIds] = useState([]);
  const [verificationOrders, setVerificationOrders] = useState([]);
  const [corrections, setCorrections] = useState([]);
  const [corrFilter, setCorrFilter] = useState("");
  const [tests, setTests] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [labVisits, setLabVisits] = useState([]);

  // Doctor visit lookup
  const [doctorVisits, setDoctorVisits] = useState([]);
  const [selectedDocVisitId, setSelectedDocVisitId] = useState("");
  const [docOrders, setDocOrders] = useState([]);
  const [docReports, setDocReports] = useState([]);

  // Modals
  const [collectModalOpen, setCollectModalOpen] = useState(false);
  const [resultItem, setResultItem] = useState(null);
  const [verifyOrderId, setVerifyOrderId] = useState(null);
  const [reportModal, setReportModal] = useState(null); // { reportId, correction }
  const [testModal, setTestModal] = useState({ open: false, test: null });
  const [returnVisit, setReturnVisit] = useState(null);
  const [returnBusy, setReturnBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setError("");
    setLoading(true);
    try {
      if (isLabAssistant) {
        const qs = buildQuery({ status: queueStatusFilter });
        const [q, t, v] = await Promise.all([
          api(`/laboratory/orders${qs}`),
          getApiReference("/laboratory/tests?include_inactive=true"),
          api("/patients/visits/queue"),
        ]);
        setQueueItems(Array.isArray(q) ? q : []);
        setTests(Array.isArray(t) ? t : []);
        setLabVisits(Array.isArray(v) ? v : []);
      } else if (isPathologist) {
        const qQs = buildQuery({ status: queueStatusFilter });
        const cQs = buildQuery({ status: corrFilter });
        const [vq, q, c, v] = await Promise.all([
          api("/laboratory/verification-queue"),
          api(`/laboratory/orders${qQs}`),
          api(`/laboratory/corrections${cQs}`),
          api("/patients/visits/queue"),
        ]);
        setVerificationOrders(Array.isArray(vq) ? vq : []);
        setQueueItems(Array.isArray(q) ? q : []);
        setCorrections(Array.isArray(c) ? c : []);
        setLabVisits(Array.isArray(v) ? v : []);
      } else if (isDoctor) {
        const cQs = buildQuery({ status: corrFilter });
        const [vis, c] = await Promise.all([
          fetchAll("/visits"),
          api(`/laboratory/corrections${cQs}`),
        ]);
        setDoctorVisits(vis);
        setCorrections(Array.isArray(c) ? c : []);
        setSelectedDocVisitId((prev) => prev || (Array.isArray(vis) && vis[0] ? vis[0].visit_id : ""));
      } else if (isAdmin) {
        const [t, d] = await Promise.all([
          getApiReference("/laboratory/tests?include_inactive=true"),
          getReference("/departments"),
        ]);
        setTests(Array.isArray(t) ? t : []);
        setDepartments(Array.isArray(d) ? d : []);
      }
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [isLabAssistant, isPathologist, isDoctor, isAdmin, queueStatusFilter, corrFilter]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!isDoctor || !selectedDocVisitId) return undefined;
    let cancelled = false;
    Promise.all([
      api(`/laboratory/visits/${encodeURIComponent(selectedDocVisitId)}/orders`).catch(() => []),
      api(`/laboratory/visits/${encodeURIComponent(selectedDocVisitId)}/reports`).catch(() => []),
    ]).then(([o, r]) => {
      if (cancelled) return;
      setDocOrders(Array.isArray(o) ? o : []);
      setDocReports(Array.isArray(r) ? r : []);
    });
    return () => { cancelled = true; };
  }, [isDoctor, selectedDocVisitId]);

  const selectedQueueObjects = useMemo(
    () => queueItems.filter((item) => selectedItemIds.includes(item.item_id)),
    [queueItems, selectedItemIds],
  );

  function toggleSelectItem(itemId) {
    setSelectedItemIds((prev) => (prev.includes(itemId) ? prev.filter((id) => id !== itemId) : [...prev, itemId]));
  }

  async function confirmReturnToDoctor() {
    if (!returnVisit) return;
    setReturnBusy(true);
    try {
      await api(`/patients/visits/${encodeURIComponent(returnVisit.visit_id)}/status`, {
        method: "PATCH",
        body: { status: "With Doctor", reason: "Laboratory work completed" },
      });
      toast.success(`Visit ${returnVisit.visit_id} returned to With Doctor.`);
      setReturnVisit(null);
      await loadAll();
    } catch (e) {
      if (!e.redirecting) setError(e.message);
    } finally {
      setReturnBusy(false);
    }
  }

  const tabs = useMemo(() => {
    if (isLabAssistant) {
      return [
        { key: "queue", label: "Work Queue", icon: "bi-eyedropper", badge: queueItems.length },
        { key: "visits", label: "Lab Visits Queue", icon: "bi-clipboard2-pulse", badge: labVisits.length },
        { key: "catalog", label: "Department Test Catalog", icon: "bi-journal-text", badge: tests.length },
      ];
    }
    if (isPathologist) {
      return [
        { key: "verification", label: "Verification Queue", icon: "bi-clipboard-check", badge: verificationOrders.length },
        { key: "corrections", label: "Correction Requests", icon: "bi-exclamation-circle", badge: corrections.length },
        { key: "queue", label: "Pending Lab Items", icon: "bi-list-check", badge: queueItems.length },
        { key: "visits", label: "Lab Visits Queue", icon: "bi-clipboard2-pulse", badge: labVisits.length },
      ];
    }
    if (isDoctor) {
      return [
        { key: "doctor-reports", label: "Orders & Reports by Visit", icon: "bi-file-earmark-medical" },
        { key: "corrections", label: "My Correction Requests", icon: "bi-exclamation-circle", badge: corrections.length },
      ];
    }
    return [{ key: "catalog", label: "Lab Test Catalog", icon: "bi-journal-text", badge: tests.length }];
  }, [isLabAssistant, isPathologist, isDoctor, queueItems.length, labVisits.length, tests.length, verificationOrders.length, corrections.length]);

  return (
    <AppShell
      title="Laboratory"
      subtitle={
        isLabAssistant
          ? "Department specimen collection, result entry, and test catalog"
          : isPathologist
            ? "Result verification, report finalization, and corrections"
            : isDoctor
              ? "Review laboratory orders, finalized reports, and correction requests"
              : "Manage hospital laboratory test catalog"
      }
      actions={
        <>
          <button type="button" className="btn btn-light" onClick={loadAll} disabled={loading}>
            <i className="bi bi-arrow-clockwise" /> Refresh
          </button>
          {(isAdmin || isLabAssistant) && tab === "catalog" && (
            <button type="button" className="btn btn-primary" onClick={() => setTestModal({ open: true, test: null })}>
              <i className="bi bi-plus-lg" /> Add Lab Test
            </button>
          )}
        </>
      }
    >
      <Alert>{error}</Alert>

      <div className="grid grid-stats">
        {isLabAssistant && (
          <>
            <StatCard icon="bi-eyedropper" label="Queue Items" value={queueItems.length} />
            <StatCard icon="bi-clipboard2-pulse" label="Lab Stage Visits" value={labVisits.length} />
            <StatCard icon="bi-journal-text" label="Department Tests" value={tests.length} />
          </>
        )}
        {isPathologist && (
          <>
            <StatCard icon="bi-clipboard-check" label="Orders to Verify" value={verificationOrders.length} />
            <StatCard icon="bi-exclamation-circle" label="Correction Requests" value={corrections.length} tone={corrections.some((c) => c.status === "Requested") ? "warning" : undefined} />
            <StatCard icon="bi-list-check" label="Pending Lab Items" value={queueItems.length} />
          </>
        )}
        {isDoctor && (
          <>
            <StatCard icon="bi-file-earmark-medical" label="Visit Orders" value={docOrders.length} />
            <StatCard icon="bi-patch-check" label="Finalized Reports" value={docReports.length} tone="success" />
            <StatCard icon="bi-exclamation-circle" label="My Correction Requests" value={corrections.length} />
          </>
        )}
        {isAdmin && (
          <>
            <StatCard icon="bi-journal-text" label="Total Lab Tests" value={tests.length} />
            <StatCard icon="bi-check-circle" label="Active Tests" value={tests.filter((t) => t.is_active).length} tone="success" />
          </>
        )}
      </div>

      <Tabs active={tab} onChange={setTab} tabs={tabs} idPrefix="lab" />

      {loading ? (
        <LoadingBlock text="Loading laboratory workspace..." />
      ) : (
        <TabPanel prefix="lab" tabKey={tab}>
          {tab === "queue" && (isLabAssistant || isPathologist) && (
            <LabWorkQueue
              queueItems={queueItems}
              queueStatusFilter={queueStatusFilter}
              onStatusFilterChange={setQueueStatusFilter}
              isLabAssistant={isLabAssistant}
              isPathologist={isPathologist}
              selectedItemIds={selectedItemIds}
              onToggleSelect={toggleSelectItem}
              selectedCount={selectedQueueObjects.length}
              onCollectSamples={() => setCollectModalOpen(true)}
              onEnterResults={setResultItem}
              onInspectOrder={setVerifyOrderId}
            />
          )}

          {tab === "verification" && isPathologist && (
            <LabVerificationQueue
              verificationOrders={verificationOrders}
              onReview={setVerifyOrderId}
            />
          )}

          {tab === "corrections" && (isPathologist || isDoctor) && (
            <LabCorrectionsTable
              corrections={corrections}
              corrFilter={corrFilter}
              onCorrFilterChange={setCorrFilter}
              isPathologist={isPathologist}
              onOpen={(c) => setReportModal({ reportId: c.report_id, correction: c })}
            />
          )}

          {tab === "doctor-reports" && isDoctor && (
            <LabDoctorReports
              doctorVisits={doctorVisits}
              selectedDocVisitId={selectedDocVisitId}
              onVisitChange={setSelectedDocVisitId}
              docOrders={docOrders}
              docReports={docReports}
              onViewReport={setReportModal}
            />
          )}

          {tab === "visits" && (isLabAssistant || isPathologist) && (
            <LabVisitsTable labVisits={labVisits} onReturn={setReturnVisit} />
          )}

          {tab === "catalog" && (isLabAssistant || isAdmin) && (
            <LabTestCatalog tests={tests} onEdit={(t) => setTestModal({ open: true, test: t })} />
          )}
        </TabPanel>
      )}

      {collectModalOpen && (
        <CollectSampleModal
          selectedItems={selectedQueueObjects}
          onClose={() => setCollectModalOpen(false)}
          onSaved={async (msg) => {
            setCollectModalOpen(false);
            setSelectedItemIds([]);
            toast.success(msg);
            await loadAll();
          }}
        />
      )}

      {resultItem && (
        <ResultEntryModal
          queueItem={resultItem}
          onClose={() => setResultItem(null)}
          onSaved={async (msg) => {
            setResultItem(null);
            toast.success(msg);
            await loadAll();
          }}
        />
      )}

      {verifyOrderId && (
        <VerifyOrderModal
          orderId={verifyOrderId}
          onClose={() => setVerifyOrderId(null)}
          onChanged={async (finalizedReportId) => {
            if (finalizedReportId) {
              setVerifyOrderId(null);
              setReportModal({ reportId: finalizedReportId, correction: null });
            }
            await loadAll();
          }}
        />
      )}

      {reportModal && (
        <ReportAndCorrectionModal
          reportId={reportModal.reportId}
          correction={reportModal.correction}
          userRole={user.role}
          onClose={() => setReportModal(null)}
          onChanged={loadAll}
        />
      )}

      {testModal.open && (
        <LabTestFormModal
          test={testModal.test}
          departments={departments}
          user={user}
          onClose={() => setTestModal({ open: false, test: null })}
          onSaved={async (msg) => {
            setTestModal({ open: false, test: null });
            invalidateReference("/laboratory/tests?include_inactive=true");
            toast.success(msg);
            await loadAll();
          }}
        />
      )}

      {returnVisit && (
        <ConfirmDialog
          title="Return Visit to Doctor?"
          message={`Move visit ${returnVisit.visit_id} (${returnVisit.patient_name}) from Lab Tests back to With Doctor?`}
          confirmLabel="Return to Doctor"
          busy={returnBusy}
          onConfirm={confirmReturnToDoctor}
          onCancel={() => setReturnVisit(null)}
        />
      )}
    </AppShell>
  );
}
