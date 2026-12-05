import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import { Modal, Tabs } from "./ui";

function ModalHarness({ onClose = () => {} }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <button onClick={() => setOpen(true)}>open</button>
      <button>outside</button>
      {open && (
        <Modal title="Dlg" onClose={() => { onClose(); setOpen(false); }}>
          <button>first</button>
          <button>middle</button>
          <button>last</button>
        </Modal>
      )}
    </div>
  );
}

describe("Modal focus management", () => {
  it("moves focus inside the modal on open", async () => {
    render(<ModalHarness />);
    await userEvent.click(screen.getByText("open"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
  });

  it("Tab wraps from last to first and Shift+Tab wraps first to last", async () => {
    render(<ModalHarness />);
    await userEvent.click(screen.getByText("open"));
    const last = screen.getByText("last");
    last.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    // first focusable in DOM order is the header Close button
    expect(document.activeElement).toBe(screen.getByLabelText("Close"));
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it("does not let focus escape the modal", async () => {
    render(<ModalHarness />);
    await userEvent.click(screen.getByText("open"));
    const first = screen.getByText("first");
    first.focus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(screen.getByRole("dialog").contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(screen.getByText("outside"));
  });

  it("Escape closes and focus returns to the trigger", async () => {
    const onClose = vi.fn();
    render(<ModalHarness onClose={onClose} />);
    const trigger = screen.getByText("open");
    await userEvent.click(trigger);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });

  it("handles a removed trigger without throwing", async () => {
    function RemoveTrigger() {
      const [open, setOpen] = useState(false);
      const [gone, setGone] = useState(false);
      return (
        <div>
          {!gone && <button onClick={() => setOpen(true)}>temp</button>}
          {open && <Modal title="D" onClose={() => setOpen(false)}><button>in</button></Modal>}
          <button onClick={() => { setGone(true); setOpen(false); }}>remove</button>
        </div>
      );
    }
    render(<RemoveTrigger />);
    await userEvent.click(screen.getByText("temp"));
    await userEvent.click(screen.getByText("remove"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("Tabs keyboard accessibility", () => {
  const tabs = [
    { key: "a", label: "Alpha" },
    { key: "b", label: "Beta" },
    { key: "c", label: "Gamma" },
  ];

  function TabsHarness() {
    const [active, setActive] = useState("a");
    return <Tabs tabs={tabs} active={active} onChange={setActive} />;
  }

  it("ArrowRight/ArrowLeft move selection and focus with wraparound", async () => {
    render(<TabsHarness />);
    const alpha = screen.getByRole("tab", { name: "Alpha" });
    alpha.focus();
    fireEvent.keyDown(alpha, { key: "ArrowRight" });
    expect(screen.getByRole("tab", { name: "Beta" })).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(screen.getByRole("tab", { name: "Beta" }));
    fireEvent.keyDown(document.activeElement, { key: "ArrowLeft" });
    expect(screen.getByRole("tab", { name: "Alpha" })).toHaveAttribute("aria-selected", "true");
    // wrap backward from first → last
    fireEvent.keyDown(document.activeElement, { key: "ArrowLeft" });
    expect(screen.getByRole("tab", { name: "Gamma" })).toHaveAttribute("aria-selected", "true");
  });

  it("Home and End jump to first/last tab", () => {
    render(<TabsHarness />);
    const beta = screen.getByRole("tab", { name: "Beta" });
    beta.focus();
    fireEvent.keyDown(beta, { key: "End" });
    expect(screen.getByRole("tab", { name: "Gamma" })).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(document.activeElement, { key: "Home" });
    expect(screen.getByRole("tab", { name: "Alpha" })).toHaveAttribute("aria-selected", "true");
  });

  it("click selection still works and inactive tabs are not tabbable", async () => {
    render(<TabsHarness />);
    await userEvent.click(screen.getByRole("tab", { name: "Gamma" }));
    expect(screen.getByRole("tab", { name: "Gamma" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Alpha" })).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("tab", { name: "Gamma" })).toHaveAttribute("tabindex", "0");
  });
});
