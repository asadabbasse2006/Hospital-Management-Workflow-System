import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import LabVisitsTable from "./LabVisitsTable";
import LabWorkQueue from "./LabWorkQueue";
import LabCorrectionsTable from "./LabCorrectionsTable";
import LabVerificationQueue from "./LabVerificationQueue";
import LabTestCatalog from "./LabTestCatalog";
import LabDoctorReports from "./LabDoctorReports";
import VerifyOrderModal from "./VerifyOrderModal";

vi.mock("../../api/client", () => ({
  api: vi.fn().mockResolvedValue({
    order_id: 1,
    order_code: "LO-1",
    patient_name: "Pat",
    patient_id: "P1",
    visit_id: "V1",
    clinical_notes: "",
    items: [
      {
        item_id: 10,
        test_code: "CBC",
        test_name: "Complete Blood Count",
        specimen_type: "Blood",
        sample_code: "S1",
        status: "Pending Verification",
        results: [
          { id: 1, analyte_name: "Hemoglobin", analyte_code: "HGB", result_value: "13.5", unit: "g/dL", reference_range: "12-16", abnormal_flag: false, notes: "" },
        ],
      },
    ],
  }),
}));

vi.mock("../Toast", () => ({
  useToast: () => ({ success: vi.fn(), info: vi.fn(), error: vi.fn() }),
}));

const noop = () => {};

function colHeaders(table) {
  return table.querySelectorAll("thead th");
}

describe("laboratory table accessibility", () => {
  it("LabVisitsTable has an accessible name, scoped columns, and a row header", () => {
    render(
      <LabVisitsTable
        labVisits={[{ visit_id: "V-1", patient_name: "Ali", patient_business_id: "B1", priority: "Routine", status: "Lab Tests", created_at: "2024-01-01" }]}
        onReturn={noop}
      />,
    );
    const table = screen.getByRole("table", { name: "Visits in Lab Tests Stage" });
    expect(colHeaders(table).length).toBe(6);
    colHeaders(table).forEach((th) => expect(th).toHaveAttribute("scope", "col"));
    expect(table.querySelector('tbody th[scope="row"]')).toHaveTextContent("V-1");
  });

  it("LabWorkQueue exposes its name and row header while keeping the select checkbox labelled", () => {
    render(
      <LabWorkQueue
        queueItems={[{ item_id: 1, order_code: "LO-9", visit_id: "V-9", patient_name: "Sara", patient_id: "P9", test_code: "LFT", test_name: "Liver", specimen_type: "Serum", sample_code: "", status: "Ordered", ordered_at: "2024-01-01" }]}
        queueStatusFilter=""
        onStatusFilterChange={noop}
        isLabAssistant
        isPathologist={false}
        selectedItemIds={[]}
        onToggleSelect={noop}
        selectedCount={0}
        onCollectSamples={noop}
        onEnterResults={noop}
        onInspectOrder={noop}
      />,
    );
    const table = screen.getByRole("table", { name: "Laboratory work queue" });
    colHeaders(table).forEach((th) => expect(th).toHaveAttribute("scope", "col"));
    expect(table.querySelector('tbody th[scope="row"]')).toHaveTextContent("LO-9");
    expect(screen.getByRole("checkbox", { name: /select lft/i })).toBeInTheDocument();
  });

  it("LabCorrectionsTable and LabVerificationQueue have distinct accessible names", () => {
    render(
      <>
        <LabCorrectionsTable
          corrections={[{ correction_id: 1, report_code: "R-1", order_code: "LO-1", reason: "Typo", status: "Requested", requested_at: "2024-01-01", resolution_note: "" }]}
          corrFilter=""
          onCorrFilterChange={noop}
          isPathologist={false}
          onOpen={noop}
        />
        <LabVerificationQueue
          verificationOrders={[{ order_id: 1, order_code: "LO-2", visit_id: "V-2", patient_name: "Bilal", patient_id: "P2", items_pending_verification: 1, items_total: 2, ready_to_finalize: false, items_outstanding: 1, created_at: "2024-01-01" }]}
          onReview={noop}
        />
      </>,
    );
    expect(screen.getByRole("table", { name: "Laboratory report corrections" })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Orders pending laboratory verification" })).toBeInTheDocument();
  });

  it("LabTestCatalog names the catalog and marks the test code as the row header", () => {
    render(
      <LabTestCatalog
        tests={[{ id: 1, code: "CBC", name: "Complete Blood Count", category: "Hematology", specimen_type: "Blood", department_id: 3, fee: 500, estimated_tat_minutes: 60, is_active: true }]}
        onEdit={noop}
      />,
    );
    const table = screen.getByRole("table", { name: "Laboratory test catalog" });
    expect(colHeaders(table)).toHaveLength(9);
    expect(table.querySelector('tbody th[scope="row"]')).toHaveTextContent("CBC");
    expect(screen.getByRole("button", { name: "Edit test" })).toBeInTheDocument();
  });

  it("LabDoctorReports gives its two tables distinguishable names", async () => {
    render(
      <LabDoctorReports
        doctorVisits={[]}
        selectedDocVisitId="V-1"
        onVisitChange={noop}
        docOrders={[{ order_id: 1, order_code: "LO-7", created_at: "2024-01-01", report_id: null, report_code: "", items: [{ item_id: 1, test_code: "RFT", test_name: "Renal", status: "Done", sample_code: "" }] }]}
        docReports={[{ report_id: 2, report_code: "LR-2", order_code: "LO-7", test_count: 1, status: "Final", finalized_at: "2024-01-02" }]}
        onViewReport={noop}
      />,
    );
    expect(await screen.findByRole("table", { name: "Finalized laboratory reports" })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Laboratory tests for order LO-7" })).toBeInTheDocument();
  });

  it("VerifyOrderModal names each results table by test code", async () => {
    render(<VerifyOrderModal orderId={1} onClose={noop} onChanged={noop} />);
    const table = await screen.findByRole("table", { name: "Laboratory results for CBC" });
    expect(colHeaders(table)).toHaveLength(6);
    expect(table.querySelector('tbody th[scope="row"]')).toHaveTextContent("Hemoglobin");
  });

  it("empty states still render instead of unnamed tables", () => {
    render(<LabTestCatalog tests={[]} onEdit={noop} />);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.getByText("No tests in catalog")).toBeInTheDocument();
  });

  it("scroll regions are keyboard-focusable and named after their table", () => {
    render(
      <LabTestCatalog
        tests={[{ id: 1, code: "CBC", name: "CBC", category: "", specimen_type: "Blood", department_id: null, fee: 1, estimated_tat_minutes: null, is_active: true }]}
        onEdit={noop}
      />,
    );
    const region = screen.getByRole("region", { name: "Laboratory test catalog" });
    expect(region).toHaveAttribute("tabindex", "0");
    expect(region.querySelector("table")).toHaveAttribute("aria-label", "Laboratory test catalog");
  });
});
