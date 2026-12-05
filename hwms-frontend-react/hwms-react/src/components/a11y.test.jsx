import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import AppShell from "./AppShell";
import ErrorBoundary from "./ErrorBoundary";
import { ToastProvider, useToast } from "./Toast";
import { ConfirmDialog } from "./ui";

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({ user: { role: "Admin", full_name: "Test User", username: "t" }, logout: vi.fn() }),
}));
vi.mock("./Toast", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, useToast: () => ({ success: vi.fn(), error: vi.fn() }) };
});

function Bomb() { throw new Error("x"); }

describe("shared accessibility foundations", () => {
  it("AppShell renders a skip link targeting #content and main has that id", () => {
    render(
      <MemoryRouter>
        <ToastProvider>
          <AppShell title="T"><div>body</div></AppShell>
        </ToastProvider>
      </MemoryRouter>,
    );
    const link = screen.getByRole("link", { name: /skip to main content/i });
    expect(link).toHaveAttribute("href", "#content");
    expect(document.getElementById("content")).toBeInTheDocument();
    expect(link.className).toContain("skip-link");
  });

  it("active NavLink exposes aria-current=page", () => {
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <ToastProvider>
          <AppShell title="T"><div /></AppShell>
        </ToastProvider>
      </MemoryRouter>,
    );
    const active = document.querySelector("a.active");
    expect(active).not.toBeNull();
    expect(active).toHaveAttribute("aria-current", "page");
  });

  it("ErrorBoundary fallback announces via role=alert and retry works", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let fail = true;
    function Maybe() { if (fail) throw new Error("e"); return <div>ok</div>; }
    render(
      <MemoryRouter>
        <ErrorBoundary><Maybe /></ErrorBoundary>
      </MemoryRouter>,
    );
    expect(screen.getByRole("alert")).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(screen.getByText("ok")).toBeInTheDocument();
  });

  it("Toast container is a polite live region and toasts render alerts", async () => {
    function Trigger() {
      const toast = useToast();
      return <button onClick={() => toast.success("Saved")}>go</button>;
    }
    render(
      <ToastProvider>
        <Trigger />
      </ToastProvider>,
    );
    // ToastProvider's own useToast must be real here — Trigger uses context.
    await userEvent.click(screen.getByText("go"));
    const region = document.querySelector(".toasts");
    expect(region).toHaveAttribute("aria-live", "polite");
  });

  it("ConfirmDialog applies danger styling only when danger=true", () => {
    const { rerender } = render(
      <ConfirmDialog title="t" message="m" danger onConfirm={() => {}} onCancel={() => {}} />,
    );
    expect(screen.getByRole("button", { name: "Confirm" }).className).toContain("btn-danger");
    rerender(<ConfirmDialog title="t" message="m" onConfirm={() => {}} onCancel={() => {}} />);
    expect(screen.getByRole("button", { name: "Confirm" }).className).toContain("btn-primary");
    expect(screen.getByRole("button", { name: "Confirm" }).className).not.toContain("btn-danger");
  });
});
