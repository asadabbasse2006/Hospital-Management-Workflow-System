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

  it("preserves input focus while typing even when parent passes a fresh inline onClose or toggles busy", async () => {
    function ControlledModalForm() {
      const [open, setOpen] = useState(false);
      const [email, setEmail] = useState("");
      const [password, setPassword] = useState("");
      const [busy, setBusy] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>open-form</button>
          {open && (
            <Modal
              title="Security Modal"
              busy={busy}
              onClose={() => setOpen(false)}
            >
              <label htmlFor="m-email">Email</label>
              <input
                id="m-email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoFocus
              />
              <label htmlFor="m-pass">Password</label>
              <input
                id="m-pass"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button type="button" onClick={() => setBusy((b) => !b)}>toggle-busy</button>
            </Modal>
          )}
        </div>
      );
    }

    const user = userEvent.setup();
    render(<ControlledModalForm />);
    const trigger = screen.getByRole("button", { name: "open-form" });
    await user.click(trigger);

    const emailInput = screen.getByLabelText("Email");
    const closeBtn = screen.getByRole("button", { name: "Close" });
    expect(document.activeElement).toBe(emailInput);

    // Type continuously into whatever currently has focus (never re-clicking the input)
    await user.keyboard("clinician@hospital.example.org");
    expect(emailInput).toHaveValue("clinician@hospital.example.org");
    expect(document.activeElement).toBe(emailInput);
    expect(document.activeElement).not.toBe(closeBtn);

    // Tab to password and type continuously
    await user.tab();
    const passInput = screen.getByLabelText("Password");
    expect(document.activeElement).toBe(passInput);
    await user.keyboard("MySecurePass!99");
    expect(passInput).toHaveValue("MySecurePass!99");
    expect(document.activeElement).toBe(passInput);

    // Toggling busy must not yank focus to Close (X), and closing restores focus to trigger
    fireEvent.click(screen.getByRole("button", { name: "toggle-busy" }));
    fireEvent.click(screen.getByRole("button", { name: "toggle-busy" }));
    expect(document.activeElement).not.toBe(closeBtn);

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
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
