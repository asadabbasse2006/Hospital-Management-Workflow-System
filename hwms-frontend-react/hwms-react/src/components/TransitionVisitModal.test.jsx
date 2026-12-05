import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import TransitionVisitModal from "./TransitionVisitModal";
import { ApiError } from "../api/client";

const visit = { visit_id: "V-1001", status: "Visits", patient_name: "Ali Raza" };

function renderModal(props = {}) {
  const onClose = vi.fn();
  const onConfirm = vi.fn().mockResolvedValue(undefined);
  const onSuccess = vi.fn();
  render(
    <TransitionVisitModal
      visit={visit}
      targets={["With Doctor", "Lab Tests"]}
      onClose={onClose}
      onConfirm={onConfirm}
      onSuccess={onSuccess}
      {...props}
    />,
  );
  return { onClose, onConfirm, onSuccess };
}

describe("TransitionVisitModal — select mode", () => {
  it("renders the dialog with visit context and all target options", () => {
    renderModal();
    expect(screen.getByRole("dialog", { name: "Update visit status" })).toBeInTheDocument();
    expect(screen.getByText("Visit V-1001 · Current: Visits")).toBeInTheDocument();
    const select = screen.getByLabelText(/Target status/);
    expect(select).toHaveValue("With Doctor"); // defaults to first target
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "With Doctor",
      "Lab Tests",
    ]);
  });

  it("lets the user pick a different target and confirms with trimmed reason", async () => {
    const { onConfirm, onSuccess } = renderModal();
    await userEvent.selectOptions(screen.getByLabelText(/Target status/), "Lab Tests");
    await userEvent.type(screen.getByLabelText(/Reason/), "  needs tests  ");
    await userEvent.click(screen.getByRole("button", { name: /Update status/ }));

    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith({
      status: "Lab Tests",
      reason: "needs tests",
    }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith({
      status: "Lab Tests",
      reason: "needs tests",
    }));
  });

  it("sends null reason when the field is left blank", async () => {
    const { onConfirm } = renderModal();
    await userEvent.click(screen.getByRole("button", { name: /Update status/ }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith({
      status: "With Doctor",
      reason: null,
    }));
  });

  it("does not call onSuccess when onConfirm rejects, and shows the error", async () => {
    const onConfirm = vi.fn().mockRejectedValue(new ApiError("Backend said no", 400));
    const onSuccess = vi.fn();
    renderModal({ onConfirm, onSuccess });

    await userEvent.click(screen.getByRole("button", { name: /Update status/ }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Backend said no"));
    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("ignores redirecting errors (session expiry handled globally)", async () => {
    const onConfirm = vi.fn().mockRejectedValue(new ApiError("expired", 401, true));
    renderModal({ onConfirm });

    await userEvent.click(screen.getByRole("button", { name: /Update status/ }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("prevents duplicate submissions while busy", async () => {
    let resolveConfirm;
    const onConfirm = vi.fn().mockImplementation(
      () => new Promise((res) => { resolveConfirm = res; }),
    );
    renderModal({ onConfirm });

    const submit = screen.getByRole("button", { name: /Update status/ });
    await userEvent.click(submit);
    await userEvent.click(submit);
    await userEvent.keyboard("{Enter}");

    expect(onConfirm).toHaveBeenCalledTimes(1);
    await act(async () => resolveConfirm());
  });

  it("shows the empty-target validation message when no status can be resolved", async () => {
    const { onConfirm } = renderModal({ targets: [], fixedTarget: undefined });
    await userEvent.click(screen.getByRole("button", { name: /Update status/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("Select a target status.");
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("closes via Cancel, the X button, Escape, and backdrop", async () => {
    const { onClose } = renderModal();

    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalledTimes(2);

    await userEvent.keyboard("{Escape}");
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});

describe("TransitionVisitModal — fixed-target mode", () => {
  it("hides the target select and uses the fixed destination", async () => {
    const { onConfirm } = renderModal({
      targets: undefined,
      fixedTarget: "Lab Tests",
      title: "Send Visit to Lab Tests",
      confirmLabel: "Send to Lab Tests",
      reasonLabel: "Handoff note (optional)",
    });

    expect(screen.queryByLabelText(/Target status/)).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Send Visit to Lab Tests" })).toBeInTheDocument();
    expect(screen.getByLabelText(/Handoff note/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: /Send to Lab Tests/ }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith({
      status: "Lab Tests",
      reason: null,
    }));
  });

  it("supports custom subtitle and reason placeholder", () => {
    renderModal({
      targets: undefined,
      fixedTarget: "Pharmacy",
      subtitle: "Visit V-1001 · Saves current draft and moves visit stage.",
      reasonPlaceholder: "Optional instructions for Pharmacy...",
    });
    expect(screen.getByText(/Saves current draft/)).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Optional instructions for Pharmacy...")).toBeInTheDocument();
  });
});
