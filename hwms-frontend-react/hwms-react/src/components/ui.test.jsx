import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import {
  Alert,
  ConfirmDialog,
  EmptyState,
  Field,
  Modal,
  Pagination,
  Spinner,
  StatusBadge,
} from "./ui";

describe("StatusBadge", () => {
  it("renders the value with the mapped tone class", () => {
    render(<StatusBadge value="Completed" />);
    const badge = screen.getByText("Completed");
    expect(badge).toHaveClass("badge", "badge-success");
  });

  it("renders an em dash with neutral tone when value is empty", () => {
    render(<StatusBadge value="" />);
    expect(screen.getByText("—")).toHaveClass("badge", "badge-neutral");
  });

  it("falls back to neutral for unmapped values and honors explicit tone", () => {
    const { rerender } = render(<StatusBadge value="Some New Status" />);
    expect(screen.getByText("Some New Status")).toHaveClass("badge-neutral");

    rerender(<StatusBadge value="Some New Status" tone="info" />);
    expect(screen.getByText("Some New Status")).toHaveClass("badge-info");
  });

  it("maps known domain statuses to their tones", () => {
    const { container } = render(
      <div>
        <StatusBadge value="Emergency" />
        <StatusBadge value="Issued" />
        <StatusBadge value="Cancelled" />
      </div>,
    );
    expect(container.querySelector(".badge-danger")).toHaveTextContent("Emergency");
    expect(container.querySelector(".badge-info")).toHaveTextContent("Issued");
    expect(container.querySelector(".badge-neutral")).toHaveTextContent("Cancelled");
  });
});

describe("Alert", () => {
  it("renders children with the danger role by default", () => {
    render(<Alert>Something failed</Alert>);
    expect(screen.getByRole("alert")).toHaveTextContent("Something failed");
    expect(screen.getByRole("alert")).toHaveClass("alert-danger");
  });

  it("renders nothing without children", () => {
    const { container } = render(<Alert>{null}</Alert>);
    expect(container).toBeEmptyDOMElement();
  });

  it("supports other types and calls onClose from the dismiss button", async () => {
    const onClose = vi.fn();
    render(
      <Alert type="success" onClose={onClose}>
        Saved
      </Alert>,
    );
    expect(screen.getByRole("status")).toHaveClass("alert-success");
    await userEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe("Spinner and EmptyState", () => {
  it("Spinner exposes a status role with an accessible label", () => {
    render(<Spinner label="Saving" />);
    expect(screen.getByRole("status", { name: "Saving" })).toBeInTheDocument();
  });

  it("EmptyState renders title, body, and action", () => {
    render(
      <EmptyState title="No patients" action={<button>Add patient</button>}>
        Try a different search.
      </EmptyState>,
    );
    expect(screen.getByText("No patients")).toBeInTheDocument();
    expect(screen.getByText("Try a different search.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add patient" })).toBeInTheDocument();
  });
});

describe("Field", () => {
  it("links the label via htmlFor, marks required, and shows errors", () => {
    render(
      <Field label="Patient name" htmlFor="patient-name" required error="Name is required">
        <input id="patient-name" />
      </Field>,
    );
    const input = screen.getByLabelText(/Patient name/);
    expect(input).toBeInTheDocument();
    expect(screen.getByText("Name is required")).toHaveClass("field-error");
    expect(screen.getByText("*")).toHaveClass("req-star");
  });
});

describe("Modal", () => {
  const base = { title: "Edit Patient", subtitle: "PAT-001", onClose: () => {} };

  it("renders title, subtitle, and children as a dialog", () => {
    render(
      <Modal {...base}>
        <p>form body</p>
      </Modal>,
    );
    expect(screen.getByRole("dialog", { name: "Edit Patient" })).toBeInTheDocument();
    expect(screen.getByText("PAT-001")).toBeInTheDocument();
    expect(screen.getByText("form body")).toBeInTheDocument();
  });

  it("renders the footer slot when provided", () => {
    render(
      <Modal {...base} footer={<button>Save</button>}>
        <p>body</p>
      </Modal>,
    );
    expect(screen.getByRole("button", { name: "Save" })).toBeInTheDocument();
  });

  it("calls onClose from the close button, Escape, and backdrop click", async () => {
    const onClose = vi.fn();
    render(
      <Modal title="M" onClose={onClose}>
        <p>body</p>
      </Modal>,
    );

    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(1);

    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(2);

    await userEvent.click(screen.getByRole("dialog").parentElement);
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("ignores Escape and backdrop dismissal while busy", async () => {
    const onClose = vi.fn();
    render(
      <Modal title="M" onClose={onClose} busy>
        <p>body</p>
      </Modal>,
    );

    await userEvent.keyboard("{Escape}");
    expect(onClose).not.toHaveBeenCalled();

    const backdrop = screen.getByRole("dialog").parentElement;
    await userEvent.click(backdrop);
    expect(onClose).not.toHaveBeenCalled();

    expect(screen.getByRole("button", { name: "Close" })).toBeDisabled();
  });
});

describe("ConfirmDialog", () => {
  const base = {
    title: "Delete item?",
    message: "This cannot be undone.",
    onConfirm: () => {},
    onCancel: () => {},
  };

  it("confirms and cancels through the shared modal", async () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ConfirmDialog
        {...base}
        confirmLabel="Delete"
        danger
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );

    expect(screen.getByRole("dialog", { name: "Delete item?" })).toBeInTheDocument();
    expect(screen.getByText("This cannot be undone.")).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("shows an error alert when error is provided", () => {
    render(<ConfirmDialog {...base} error="Server rejected the action" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Server rejected the action");
  });
});

describe("Pagination", () => {
  const base = { page: 1, pageSize: 10, total: 25, onPage: () => {} };

  it("shows an empty-state label when there are no records", () => {
    render(<Pagination {...base} total={0} />);
    expect(screen.getByText("No records")).toBeInTheDocument();
    expect(screen.getByText("Page 1 of 1")).toBeInTheDocument();
  });

  it("computes the visible range and page count", () => {
    render(<Pagination {...base} />);
    expect(screen.getByText("Showing 1–10 of 25")).toBeInTheDocument();
    expect(screen.getByText("Page 1 of 3")).toBeInTheDocument();
  });

  it("navigates pages and disables buttons at the boundaries", async () => {
    const onPage = vi.fn();
    const { rerender } = render(<Pagination {...base} onPage={onPage} />);
    expect(screen.getByRole("button", { name: /previous/i })).toBeDisabled();

    await userEvent.click(screen.getByRole("button", { name: /next/i }));
    expect(onPage).toHaveBeenCalledWith(2);

    rerender(<Pagination {...base} page={3} onPage={onPage} />);
    expect(screen.getByRole("button", { name: /next/i })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: /previous/i }));
    expect(onPage).toHaveBeenCalledWith(2);
  });

  it("exposes the current page via aria-current on a single status region", () => {
    render(<Pagination {...base} />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Page 1 of 3");
    expect(status).toHaveAttribute("aria-current", "page");
    expect(screen.getAllByRole("status")).toHaveLength(1);
  });

  it("announces the updated page and total when the page changes", () => {
    const { rerender } = render(<Pagination {...base} page={1} />);
    expect(screen.getByRole("status")).toHaveTextContent("Page 1 of 3");
    rerender(<Pagination {...base} page={2} />);
    expect(screen.getByRole("status")).toHaveTextContent("Page 2 of 3");
    rerender(<Pagination {...base} page={3} total={30} pageSize={10} />);
    expect(screen.getByRole("status")).toHaveTextContent("Page 3 of 3");
  });

  it("keeps Previous disabled on page 1 and Next enabled until the last page", () => {
    render(<Pagination {...base} page={1} />);
    expect(screen.getByRole("button", { name: /previous/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /next/i })).toBeEnabled();
  });

  it("keeps Next disabled on the last page and Previous enabled", () => {
    render(<Pagination {...base} page={3} />);
    expect(screen.getByRole("button", { name: /next/i })).toBeDisabled();
    expect(screen.getByRole("button", { name: /previous/i })).toBeEnabled();
  });
});
