import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import LabWorkQueue from "./LabWorkQueue";
import LabVerificationQueue from "./LabVerificationQueue";
import LabTestCatalog from "./LabTestCatalog";

const queueItem = {
  item_id: 1, order_id: 10, order_code: "ORD-1", visit_id: "V-1",
  patient_name: "Ali", patient_id: "P-1", test_code: "CBC",
  test_name: "Complete Blood Count", specimen_type: "Blood",
  sample_code: null, status: "Ordered", ordered_at: "2024-01-01T10:00:00Z",
};

describe("LabWorkQueue", () => {
  const base = {
    queueItems: [queueItem],
    queueStatusFilter: "",
    onStatusFilterChange: vi.fn(),
    isLabAssistant: true,
    isPathologist: false,
    selectedItemIds: [],
    onToggleSelect: vi.fn(),
    selectedCount: 0,
    onCollectSamples: vi.fn(),
    onEnterResults: vi.fn(),
    onInspectOrder: vi.fn(),
  };

  it("shows the empty state when there are no items", () => {
    render(<LabWorkQueue {...base} queueItems={[]} />);
    expect(screen.getByText("No laboratory items waiting")).toBeInTheDocument();
  });

  it("lets a Lab Assistant select an Ordered item and shows the collect button", async () => {
    const onToggleSelect = vi.fn();
    render(<LabWorkQueue {...base} onToggleSelect={onToggleSelect} selectedItemIds={[1]} selectedCount={1} />);

    const checkbox = screen.getByRole("checkbox", { name: "Select CBC" });
    expect(checkbox).toBeChecked();
    await userEvent.click(checkbox);
    expect(onToggleSelect).toHaveBeenCalledWith(1);
    expect(screen.getByRole("button", { name: /Collect Sample \(1\)/ })).toBeInTheDocument();
  });

  it("shows Enter Results for collected items and Inspect Order for pathologists", async () => {
    const onEnterResults = vi.fn();
    const collected = { ...queueItem, status: "Specimen Collected" };
    const { rerender } = render(
      <LabWorkQueue {...base} queueItems={[collected]} onEnterResults={onEnterResults} />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Enter Results" }));
    expect(onEnterResults).toHaveBeenCalledWith(collected);

    const onInspectOrder = vi.fn();
    rerender(
      <LabWorkQueue
        {...base}
        isLabAssistant={false}
        isPathologist
        queueItems={[queueItem]}
        onInspectOrder={onInspectOrder}
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Inspect Order" }));
    expect(onInspectOrder).toHaveBeenCalledWith(10);
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("filters status options by role", () => {
    const { rerender } = render(<LabWorkQueue {...base} />);
    const select = screen.getByLabelText("Filter queue status");
    expect(screen.getByRole("option", { name: "Ordered" })).toBeInTheDocument();

    rerender(<LabWorkQueue {...base} isLabAssistant={false} isPathologist />);
    expect(screen.getByRole("option", { name: "Pending Verification" })).toBeInTheDocument();
    expect(screen.queryByRole("option", { name: "Ordered" })).not.toBeInTheDocument();
    expect(select).toBeInTheDocument();
  });
});

describe("LabVerificationQueue", () => {
  it("renders orders with readiness badge and review action", async () => {
    const onReview = vi.fn();
    const order = {
      order_id: 5, order_code: "ORD-9", visit_id: "V-2", patient_name: "Sara",
      patient_id: "P-2", items_pending_verification: 2, items_total: 3,
      items_outstanding: 1, ready_to_finalize: true, created_at: "2024-01-02T08:00:00Z",
    };
    render(<LabVerificationQueue verificationOrders={[order]} onReview={onReview} />);
    expect(screen.getByText("ORD-9")).toBeInTheDocument();
    expect(screen.getByText("Ready to Finalize")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Review Order" }));
    expect(onReview).toHaveBeenCalledWith(5);
  });
});

describe("LabTestCatalog", () => {
  it("renders test rows and invokes onEdit", async () => {
    const onEdit = vi.fn();
    const test = { id: 3, code: "CBC", name: "Complete Blood Count", category: "Hematology", specimen_type: "Blood", department_id: 2, fee: 500, estimated_tat_minutes: 60, is_active: true };
    render(<LabTestCatalog tests={[test]} onEdit={onEdit} />);
    expect(screen.getByText("CBC")).toBeInTheDocument();
    expect(screen.getByText("Hematology")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Edit test" }));
    expect(onEdit).toHaveBeenCalledWith(test);
  });

  it("shows the empty state", () => {
    render(<LabTestCatalog tests={[]} onEdit={() => {}} />);
    expect(screen.getByText("No tests in catalog")).toBeInTheDocument();
  });
});
