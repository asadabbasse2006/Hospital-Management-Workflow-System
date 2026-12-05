import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import ErrorBoundary from "./ErrorBoundary";
import NotFoundPage from "../pages/NotFoundPage";

function Bomb({ shouldThrow }) {
  if (shouldThrow) throw new Error("Sensitive internal detail XYZ-123");
  return <div>Healthy content</div>;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("ErrorBoundary", () => {
  it("renders children normally when nothing throws", () => {
    render(
      <MemoryRouter>
        <ErrorBoundary>
          <div>Hello</div>
        </ErrorBoundary>
      </MemoryRouter>,
    );
    expect(screen.getByText("Hello")).toBeInTheDocument();
  });

  it("shows fallback UI instead of crashing when a child throws", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <MemoryRouter>
        <ErrorBoundary>
          <Bomb shouldThrow />
        </ErrorBoundary>
      </MemoryRouter>,
    );
    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Try Again/i })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Back to Dashboard/i })).toHaveAttribute("href", "/dashboard");
  });

  it("does not expose error details to users", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <MemoryRouter>
        <ErrorBoundary>
          <Bomb shouldThrow />
        </ErrorBoundary>
      </MemoryRouter>,
    );
    expect(screen.queryByText(/XYZ-123/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Sensitive internal detail/)).not.toBeInTheDocument();
  });

  it("logs errors via console.error in development", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <MemoryRouter>
        <ErrorBoundary>
          <Bomb shouldThrow />
        </ErrorBoundary>
      </MemoryRouter>,
    );
    expect(spy).toHaveBeenCalled();
  });

  it("Try Again resets the boundary and re-renders children", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    let shouldThrow = true;
    function ConditionalBomb() {
      if (shouldThrow) throw new Error("boom");
      return <div>Recovered</div>;
    }
    render(
      <MemoryRouter>
        <ErrorBoundary>
          <ConditionalBomb />
        </ErrorBoundary>
      </MemoryRouter>,
    );
    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
    shouldThrow = false;
    await userEvent.click(screen.getByRole("button", { name: /Try Again/i }));
    expect(screen.getByText("Recovered")).toBeInTheDocument();
    expect(screen.queryByText("Something went wrong")).not.toBeInTheDocument();
  });
});

describe("NotFoundPage", () => {
  it("renders the 404 heading and message", () => {
    render(
      <MemoryRouter>
        <NotFoundPage />
      </MemoryRouter>,
    );
    expect(screen.getByText("404")).toBeInTheDocument();
    expect(screen.getByText("Page Not Found")).toBeInTheDocument();
    expect(screen.getByText(/does not exist or may have been moved/i)).toBeInTheDocument();
  });

  it("links to the dashboard route", () => {
    render(
      <MemoryRouter>
        <NotFoundPage />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: /Go to Dashboard/i })).toHaveAttribute("href", "/dashboard");
  });
});
