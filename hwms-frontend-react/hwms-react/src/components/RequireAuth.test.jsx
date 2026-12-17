import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import RequireAuth from "./RequireAuth";
import { ROUTE_ROLES, ROLES } from "../config";

const authState = vi.hoisted(() => ({
  current: { status: "unknown", user: null, refresh: () => {} },
}));

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({ refresh: () => {}, ...authState.current }),
}));

function renderGuard(path, roles) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/login" element={<div>LOGIN PAGE</div>} />
        <Route path="/dashboard" element={<div>DASHBOARD</div>} />
        <Route
          path={path}
          element={
            <RequireAuth roles={roles}>
              <div>PROTECTED CONTENT</div>
            </RequireAuth>
          }
        />
        <Route path="*" element={<div>NOT FOUND</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("RequireAuth", () => {
  it("shows a loading indicator while auth status is unknown", () => {
    authState.current = { status: "unknown", user: null };
    renderGuard("/patients", ROUTE_ROLES.patients);
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.queryByText("PROTECTED CONTENT")).not.toBeInTheDocument();
  });

  it("shows a loading indicator while the session is loading", () => {
    authState.current = { status: "loading", user: null };
    renderGuard("/patients", ROUTE_ROLES.patients);
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.queryByText("PROTECTED CONTENT")).not.toBeInTheDocument();
  });

  it("redirects anonymous users to /login preserving the requested path", () => {
    authState.current = { status: "anon", user: null };
    function LocationProbe() {
      const location = useLocation();
      return (
        <div>
          LOGIN PAGE
          <span data-testid="from">{String(location.state?.from)}</span>
          <span data-testid="reason">{String(location.state?.reason)}</span>
        </div>
      );
    }
    render(
      <MemoryRouter initialEntries={["/visits"]}>
        <Routes>
          <Route
            path="/visits"
            element={
              <RequireAuth roles={ROUTE_ROLES.visits}>
                <div>PROTECTED</div>
              </RequireAuth>
            }
          />
          <Route path="/login" element={<LocationProbe />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("LOGIN PAGE")).toBeInTheDocument();
    expect(screen.getByTestId("from")).toHaveTextContent("/visits");
    expect(screen.getByTestId("reason")).toHaveTextContent("expired");
  });

  it("redirects users who just logged out back to '/' instead of '/login'", () => {
    authState.current = { status: "anon", user: null, reason: "logout" };
    render(
      <MemoryRouter initialEntries={["/dashboard"]}>
        <Routes>
          <Route path="/" element={<div>PUBLIC HOME</div>} />
          <Route path="/login" element={<div>LOGIN PAGE</div>} />
          <Route
            path="/dashboard"
            element={
              <RequireAuth>
                <div>DASHBOARD</div>
              </RequireAuth>
            }
          />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByText("PUBLIC HOME")).toBeInTheDocument();
    expect(screen.queryByText("LOGIN PAGE")).not.toBeInTheDocument();
  });

  it("redirects authenticated users without the required role to /dashboard", () => {
    authState.current = { status: "authed", user: { role: ROLES.RECEPTIONIST } };
    renderGuard("/laboratory", ROUTE_ROLES.laboratory);
    expect(screen.getByText("DASHBOARD")).toBeInTheDocument();
    expect(screen.queryByText("PROTECTED CONTENT")).not.toBeInTheDocument();
  });

  it("renders children for a permitted role", () => {
    authState.current = { status: "authed", user: { role: ROLES.DOCTOR } };
    renderGuard("/consultations", ROUTE_ROLES.consultations);
    expect(screen.getByText("PROTECTED CONTENT")).toBeInTheDocument();
  });

  it("allows any authenticated role when roles is undefined (dashboard-style guard)", () => {
    authState.current = { status: "authed", user: { role: ROLES.PRINTING } };
    renderGuard("/open-page", undefined);
    expect(screen.getByText("PROTECTED CONTENT")).toBeInTheDocument();
  });

  it("renders children for every role on ALL_ROLES routes like /profile", () => {
    authState.current = { status: "authed", user: { role: ROLES.PRINTING } };
    renderGuard("/profile", ROUTE_ROLES.profile);
    expect(screen.getByText("PROTECTED CONTENT")).toBeInTheDocument();
  });

  it("denies a role that is not in the route's list", () => {
    authState.current = { status: "authed", user: { role: ROLES.LAB_ASSISTANT } };
    renderGuard("/users", ROUTE_ROLES.users);
    expect(screen.getByText("DASHBOARD")).toBeInTheDocument();
    expect(screen.queryByText("PROTECTED CONTENT")).not.toBeInTheDocument();
  });

  it("allows Admin on admin-only routes", () => {
    authState.current = { status: "authed", user: { role: ROLES.ADMIN } };
    renderGuard("/users", ROUTE_ROLES.users);
    expect(screen.getByText("PROTECTED CONTENT")).toBeInTheDocument();
  });
});
