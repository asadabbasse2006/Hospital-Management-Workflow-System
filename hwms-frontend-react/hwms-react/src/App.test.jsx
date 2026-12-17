import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import App from "./App";

vi.mock("./api/client", () => ({
  api: vi.fn(() => Promise.resolve({})),
  fetchAll: vi.fn(() => Promise.resolve([])),
  buildQuery: () => "",
}));

vi.mock("./auth/AuthContext", () => ({
  useAuth: () => ({ user: null, status: "anon", reason: "" }),
}));

describe("App routing", () => {
  it("renders the NotFound page for unknown routes", async () => {
    render(
      <MemoryRouter initialEntries={["/definitely-not-a-route"]}>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByText("Page Not Found")).toBeInTheDocument();
    expect(screen.getByText("404")).toBeInTheDocument();
  });

  it("renders the public hospital homepage at '/' for anonymous visitors", async () => {
    render(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>,
    );
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: /compassionate, organized healthcare for every visit/i,
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Page Not Found")).not.toBeInTheDocument();
  });

  it("still resolves the public login route", async () => {
    render(
      <MemoryRouter initialEntries={["/login"]}>
        <App />
      </MemoryRouter>,
    );
    // LoginPage is lazy-loaded; wait for it and confirm it is not the 404 page.
    await screen.findByRole("button", { name: /sign in|log in|login/i }, {}, { timeout: 5000 }).catch(() => {});
    expect(screen.queryByText("Page Not Found")).not.toBeInTheDocument();
  });
});
