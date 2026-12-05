import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import LabReportViewer from "./LabReportViewer";

const report = {
  report_code: "LAB-2024-001",
  status: "Finalized",
  order_code: "ORD-55",
  finalized_at: "2024-01-15T10:30:00.000Z",
  last_corrected_at: "2024-01-16T09:00:00.000Z",
  items: [
    {
      item_id: 1,
      test_code: "CBC",
      test_name: "Complete Blood Count",
      specimen_type: "Blood",
      sample_code: "SMP-001",
      status: "Finalized",
      results: [
        {
          id: 11,
          analyte_code: "WBC",
          analyte_name: "White Blood Cells",
          result_value: "11.2",
          unit: "10^3/uL",
          reference_range: "4.0-11.0",
          abnormal_flag: true,
          notes: "Elevated",
        },
        {
          id: 12,
          analyte_code: "RBC",
          analyte_name: "Red Blood Cells",
          result_value: "4.8",
          unit: "10^6/uL",
          reference_range: "4.2-5.9",
          abnormal_flag: false,
          notes: null,
        },
        {
          id: 13,
          analyte_code: "HGB",
          analyte_name: "Hemoglobin",
          result_value: "13.5",
          unit: "g/dL",
          reference_range: "12-16",
          abnormal_flag: null,
          notes: null,
        },
      ],
    },
    {
      item_id: 2,
      test_code: "LFT",
      test_name: "Liver Function Test",
      specimen_type: "Serum",
      sample_code: null,
      status: "Resulted",
      results: [],
    },
  ],
};

describe("LabReportViewer", () => {
  it("renders nothing when report is absent", () => {
    const { container } = render(<LabReportViewer report={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders the report header with code, status, and finalized date", () => {
    const { container } = render(<LabReportViewer report={report} />);
    const header = container.querySelector(".detail-list");
    expect(within(header).getByText("LAB-2024-001")).toBeInTheDocument();
    expect(within(header).getByText("Finalized")).toBeInTheDocument();
    expect(within(header).getByText("Finalized At")).toBeInTheDocument();
    expect(within(header).queryByText("Order Code")).not.toBeInTheDocument();
    expect(within(header).queryByText("Last Corrected")).not.toBeInTheDocument();
  });

  it("shows optional header rows only when enabled", () => {
    render(<LabReportViewer report={report} showOrderCode showLastCorrected />);
    expect(screen.getByText("ORD-55")).toBeInTheDocument();
    expect(screen.getByText("Last Corrected")).toBeInTheDocument();
  });

  it("renders each test item with code, name, sample line, and status", () => {
    render(<LabReportViewer report={report} />);
    expect(screen.getByText("CBC — Complete Blood Count")).toBeInTheDocument();
    expect(screen.getByText("LFT — Liver Function Test")).toBeInTheDocument();
    expect(screen.getByText("Sample: SMP-001")).toBeInTheDocument();
    expect(screen.getByText("Sample: —")).toBeInTheDocument();
  });

  it("renders the specimen+sample variant when specimenInfo is set", () => {
    render(<LabReportViewer report={report} specimenInfo />);
    expect(screen.getByText(/Specimen: Blood/)).toBeInTheDocument();
    expect(screen.getByText(/Specimen: Serum/)).toBeInTheDocument();
    expect(screen.queryByText("Sample: SMP-001")).not.toBeInTheDocument();
  });

  it("renders analyte rows with values, units, ranges, flags, and notes", () => {
    render(<LabReportViewer report={report} showNotes resultHeader="Value" />);

    const table = screen.getAllByRole("table")[0];
    expect(within(table).getByText("Value")).toBeInTheDocument();
    expect(within(table).getByText("Notes")).toBeInTheDocument();

    expect(screen.getByText("White Blood Cells")).toBeInTheDocument();
    expect(screen.getByText("WBC")).toBeInTheDocument();
    expect(screen.getByText("11.2")).toBeInTheDocument();
    expect(screen.getByText("10^3/uL")).toBeInTheDocument();
    expect(screen.getByText("4.0-11.0")).toBeInTheDocument();
    expect(screen.getByText("Elevated")).toBeInTheDocument();

    // abnormal flag badges
    expect(screen.getByText("Abnormal")).toHaveClass("badge-danger");
    expect(screen.getByText("Normal")).toHaveClass("badge-success");
    // null flag and null notes render dashes, not badges
    const hgbRow = screen.getByText("Hemoglobin").closest("tr");
    expect(within(hgbRow).queryByText("Abnormal")).not.toBeInTheDocument();
    expect(within(hgbRow).queryByText("Normal")).not.toBeInTheDocument();
    expect(within(hgbRow).getAllByText("—").length).toBeGreaterThanOrEqual(2);
  });

  it("hides the Notes column unless showNotes is set", () => {
    render(<LabReportViewer report={report} />);
    expect(screen.queryByText("Notes")).not.toBeInTheDocument();
    expect(screen.queryByText("Elevated")).not.toBeInTheDocument();
  });

  it("shows the empty-results message instead of a table when provided", () => {
    render(<LabReportViewer report={report} emptyResultsMessage="No analyte values available." />);
    expect(screen.getByText("No analyte values available.")).toBeInTheDocument();
    // CBC still has results -> its table remains; LFT has none -> message shown once
    expect(screen.getAllByRole("table")).toHaveLength(1);
  });

  it("renders an empty table for items without results when no message is given", () => {
    render(<LabReportViewer report={report} />);
    expect(screen.getAllByRole("table")).toHaveLength(2);
  });

  it("renders the banner node between header and items", () => {
    render(
      <LabReportViewer
        report={report}
        banner={<div data-testid="banner">Open correction request</div>}
      />,
    );
    expect(screen.getByTestId("banner")).toBeInTheDocument();
  });

  it("shows Edit buttons and the Correct column only in edit mode", async () => {
    const onToggleEdit = vi.fn();
    const { rerender } = render(<LabReportViewer report={report} />);
    expect(screen.queryByText("Correct")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit" })).not.toBeInTheDocument();

    rerender(
      <LabReportViewer
        report={report}
        canEdit
        edits={{}}
        onToggleEdit={onToggleEdit}
        onEditField={() => {}}
      />,
    );
    const editButtons = screen.getAllByRole("button", { name: "Edit" });
    expect(editButtons).toHaveLength(3); // one per result row of the CBC item
    await userEvent.click(editButtons[0]);
    expect(onToggleEdit).toHaveBeenCalledWith(report.items[0].results[0]);
  });

  it("renders edit inputs and reports field changes via onEditField", async () => {
    const onEditField = vi.fn();
    const edits = {
      11: {
        result_id: 11,
        result_value: "12.0",
        unit: "10^3/uL",
        reference_range: "4.0-11.0",
        abnormal_flag: "false",
        notes: "Elevated",
      },
    };
    render(
      <LabReportViewer
        report={report}
        canEdit
        edits={edits}
        onToggleEdit={() => {}}
        onEditField={onEditField}
      />,
    );

    const wbcRow = screen.getByText("White Blood Cells").closest("tr");
    const valueInput = within(wbcRow).getByDisplayValue("12.0");
    fireEvent.change(valueInput, { target: { value: "12.5" } });
    expect(onEditField).toHaveBeenCalledWith(11, "result_value", "12.5");

    expect(within(wbcRow).getByRole("button", { name: "Undo" })).toBeInTheDocument();
    expect(within(wbcRow).getByDisplayValue("10^3/uL")).toBeInTheDocument();
    expect(within(wbcRow).getByDisplayValue("4.0-11.0")).toBeInTheDocument();
  });

  it("handles missing optional fields without crashing", () => {
    const sparse = {
      report_code: "LAB-X",
      status: "Resulted",
      items: [
        {
          item_id: 9,
          test_code: "X",
          test_name: "Sparse Test",
          status: "Resulted",
          results: [
            { id: 90, analyte_code: "A1", analyte_name: "Analyte One", result_value: "1" },
          ],
        },
      ],
    };
    render(<LabReportViewer report={sparse} />);
    expect(screen.getByText("LAB-X")).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument();
    // missing unit/range/notes render as dashes
    const row = screen.getByText("Analyte One").closest("tr");
    expect(within(row).getAllByText("—").length).toBeGreaterThanOrEqual(3);
  });
});
