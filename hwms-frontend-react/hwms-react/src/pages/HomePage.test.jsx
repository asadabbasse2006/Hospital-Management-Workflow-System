import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "../App";
import { AuthProvider } from "../auth/AuthContext";
import { ToastProvider } from "../components/Toast";
import { ROLES } from "../config";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    api: vi.fn(),
    fetchAll: vi.fn(() => Promise.resolve([])),
    setCsrfToken: vi.fn(),
    clearCsrfToken: vi.fn(),
    setUnauthorizedHandler: vi.fn(),
  };
});

import { api, ApiError } from "../api/client";

function renderFullApp(initialPath = "/") {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <ToastProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </ToastProvider>
    </MemoryRouter>,
  );
}

describe("Public Homepage & End-to-End Routing Flows", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it("displays the public landing page at '/' for unauthenticated visitors without internal data", async () => {
    api.mockRejectedValueOnce(new ApiError("Authentication required.", 401));

    renderFullApp("/");

    // Hero heading and hospital illustration
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: /compassionate, organized healthcare for every visit/i,
      }),
    ).toBeInTheDocument();

    const heroImg = screen.getByRole("img", {
      name: /illustration of the hospital campus/i,
    });
    expect(heroImg).toHaveAttribute("src", "/hospital-hero.svg");

    // Primary navigation links (Home, About, Services, Contact)
    const primaryNav = screen.getByRole("navigation", { name: /primary navigation/i });
    expect(within(primaryNav).getByRole("link", { name: "Home" })).toHaveAttribute("href", "#home");
    expect(within(primaryNav).getByRole("link", { name: "About" })).toHaveAttribute("href", "#about");
    expect(within(primaryNav).getByRole("link", { name: "Services" })).toHaveAttribute("href", "#services");
    expect(within(primaryNav).getByRole("link", { name: "Contact" })).toHaveAttribute("href", "#contact");

    // Required public sections and footer
    expect(screen.getByRole("heading", { name: /designed around safe, reliable patient care/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /core clinical & patient support services/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /reach our reception & support desk/i })).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: /footer navigation/i })).toBeInTheDocument();

    // No internal sidebar or private dashboard widgets
    expect(screen.queryByRole("complementary", { name: /sidebar/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/hospital statistics/i)).not.toBeInTheDocument();
  });

  it("toggles mobile navigation menu open and closed via button, link click, and Escape key", async () => {
    api.mockRejectedValueOnce(new ApiError("Authentication required.", 401));
    const user = userEvent.setup();

    renderFullApp("/");

    const menuBtn = await screen.findByRole("button", { name: /open navigation menu/i });
    const nav = document.getElementById("public-nav-menu");
    expect(menuBtn).toHaveAttribute("aria-expanded", "false");
    expect(nav.className).not.toContain("open");

    // Open mobile menu
    await user.click(menuBtn);
    const closeBtn = screen.getByRole("button", { name: /close navigation menu/i });
    expect(closeBtn).toHaveAttribute("aria-expanded", "true");
    expect(nav.className).toContain("open");

    // Pressing Escape closes the mobile menu
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.getByRole("button", { name: /open navigation menu/i })).toHaveAttribute("aria-expanded", "false");
    expect(nav.className).not.toContain("open");

    // Re-open and click a nav link to close
    await user.click(screen.getByRole("button", { name: /open navigation menu/i }));
    expect(nav.className).toContain("open");
    await user.click(within(nav).getByRole("link", { name: "Services" }));
    expect(nav.className).not.toContain("open");
  });

  it("navigates from the homepage Login button to '/login' and back to '/'", async () => {
    api.mockRejectedValueOnce(new ApiError("Authentication required.", 401));
    const user = userEvent.setup();

    renderFullApp("/");

    const headerActions = document.querySelector(".public-header-actions");
    const loginLink = within(headerActions).getByRole("link", { name: /login/i });
    await user.click(loginLink);

    expect(await screen.findByRole("heading", { name: /welcome back/i })).toBeInTheDocument();

    // Return to public homepage link on login card
    await user.click(screen.getByRole("link", { name: /back to hospital homepage/i }));
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: /compassionate, organized healthcare for every visit/i,
      }),
    ).toBeInTheDocument();
  });

  it("supports standard login, redirects to dashboard, and returns to '/' on logout", async () => {
    const receptionist = {
      id: 2,
      username: "rec.sara",
      full_name: "Sara Khan",
      role: ROLES.RECEPTIONIST,
    };

    api.mockImplementation((path) => {
      if (path === "/auth/me") return Promise.reject(new ApiError("Authentication required.", 401));
      if (path === "/auth/login") return Promise.resolve({ user: receptionist, csrf_token: "csrf-rec" });
      if (path === "/dashboard/receptionist") {
        return Promise.resolve({
          today_appointments: 4,
          arrived_appointments: 2,
          pending_appointments: 2,
          waiting_visits: 1,
          active_visits: 3,
          completed_visits_today: 5,
        });
      }
      if (path === "/auth/logout") return Promise.resolve({ status: "logged_out" });
      return Promise.resolve({});
    });

    const user = userEvent.setup();
    renderFullApp("/");

    const headerActions = document.querySelector(".public-header-actions");
    await user.click(within(headerActions).getByRole("link", { name: /login/i }));

    await screen.findByLabelText("Username");
    await user.type(screen.getByLabelText("Username"), "rec.sara");
    await user.type(screen.getByLabelText("Password"), "ValidPass!123");
    await user.click(screen.getByRole("button", { name: /^sign in$/i }));

    // Redirected to Receptionist Dashboard
    expect(await screen.findByRole("heading", { name: "Receptionist Dashboard" })).toBeInTheDocument();

    // Logout returns to "/" public homepage, NOT "/login"
    await user.click(screen.getByRole("button", { name: /sign out/i }));
    expect(
      await screen.findByRole("heading", {
        level: 1,
        name: /compassionate, organized healthcare for every visit/i,
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /welcome back/i })).not.toBeInTheDocument();
  });

  it("preserves full 2FA OTP challenge login flow and redirects to the user's dashboard", async () => {
    const doctorUser = {
      id: 3,
      username: "dr.ahmed",
      full_name: "Dr. Ahmed",
      role: ROLES.DOCTOR,
    };

    api.mockImplementation((path) => {
      if (path === "/auth/me") return Promise.reject(new ApiError("Authentication required.", 401));
      if (path === "/auth/login") {
        return Promise.resolve({
          requires_2fa: true,
          challenge_id: "chal-2fa-99",
          method: "email",
          masked_destination: "dr***@hospital.org",
          expires_in_seconds: 600,
          resend_cooldown_seconds: 60,
          resends_remaining: 3,
        });
      }
      if (path === "/auth/verify-2fa") {
        return Promise.resolve({ user: doctorUser, csrf_token: "csrf-doc" });
      }
      if (path === "/dashboard/doctor") {
        return Promise.resolve({
          assigned_active_visits: 2,
          pending_consultations: 1,
          completed_consultations: 8,
        });
      }
      if (path === "/doctor-queue/active-visits") {
        return Promise.resolve([]);
      }
      return Promise.resolve({});
    });

    const user = userEvent.setup();
    renderFullApp("/login");

    await screen.findByLabelText("Username");
    await user.type(screen.getByLabelText("Username"), "dr.ahmed");
    await user.type(screen.getByLabelText("Password"), "DoctorPass!123");
    await user.click(screen.getByRole("button", { name: /^sign in$/i }));

    expect(await screen.findByRole("heading", { name: "Two-Factor Verification" })).toBeInTheDocument();
    await user.type(screen.getByLabelText("Verification Code"), "739182");
    await user.click(screen.getByRole("button", { name: /verify & sign in/i }));

    expect(await screen.findByRole("heading", { name: "Doctor Dashboard" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "My Active Visits" })).toBeInTheDocument();
  });

  it("blocks unauthenticated access to protected routes and redirects to '/login'", async () => {
    api.mockRejectedValueOnce(new ApiError("Authentication required.", 401));

    renderFullApp("/patients");

    expect(await screen.findByRole("heading", { name: /welcome back/i })).toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: /sidebar/i })).not.toBeInTheDocument();
  });

  it("prevents authenticated users from seeing '/login' and redirects '/' to each role's dashboard", async () => {
    const roleExpectations = [
      { role: ROLES.ADMIN, endpoint: "/dashboard/admin", heading: "Dashboard Overview" },
      { role: ROLES.RECEPTIONIST, endpoint: "/dashboard/receptionist", heading: "Receptionist Dashboard" },
      { role: ROLES.DOCTOR, endpoint: "/dashboard/doctor", heading: "Doctor Dashboard" },
      { role: ROLES.LAB_ASSISTANT, endpoint: "/dashboard/laboratory", heading: "Laboratory Dashboard" },
      { role: ROLES.PATHOLOGIST, endpoint: "/dashboard/laboratory", heading: "Laboratory Dashboard" },
      { role: ROLES.PHARMACY, endpoint: "/dashboard/pharmacy", heading: "Pharmacy Dashboard" },
      { role: ROLES.PRINTING, endpoint: "/printing/queue", heading: "Printing Queue" },
    ];

    for (const item of roleExpectations) {
      cleanup();
      vi.clearAllMocks();

      api.mockImplementation((path) => {
        if (path === "/auth/me") {
          return Promise.resolve({
            id: 10,
            username: "staff.user",
            full_name: "Staff User",
            role: item.role,
          });
        }
        if (path.startsWith("/printing") || path === "/doctor-queue/active-visits") {
          return Promise.resolve([]);
        }
        return Promise.resolve({});
      });

      // Visiting "/" while authenticated redirects straight to the role's dashboard
      renderFullApp("/");
      expect(await screen.findByRole("heading", { level: 1, name: item.heading })).toBeInTheDocument();
    }

    // Visiting "/login" while authenticated never renders the login form
    cleanup();
    vi.clearAllMocks();
    api.mockImplementation((path) => {
      if (path === "/auth/me") {
        return Promise.resolve({
          id: 1,
          username: "admin",
          full_name: "Admin User",
          role: ROLES.ADMIN,
        });
      }
      return Promise.resolve({});
    });

    renderFullApp("/login");
    expect(await screen.findByRole("heading", { level: 1, name: "Dashboard Overview" })).toBeInTheDocument();
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
  });

  it("restores authenticated protected routes on page refresh and returns to '/' on ProfilePage logout", async () => {
    const doctorUser = {
      id: 4,
      username: "dr.refresh",
      full_name: "Dr. Refresh",
      role: ROLES.DOCTOR,
    };

    api.mockImplementation((path) => {
      if (path === "/auth/me") return Promise.resolve(doctorUser);
      if (path === "/auth/2fa/status") {
        return Promise.resolve({
          is_2fa_enabled: false,
          method: "email",
          email: "dr.refresh@hospital.org",
          email_verified: true,
          pending_email: null,
          two_factor_enabled_at: null,
        });
      }
      if (path === "/auth/logout") return Promise.resolve({ status: "logged_out" });
      return Promise.resolve([]);
    });

    const user = userEvent.setup();
    // Simulate hard browser refresh directly on protected "/profile" route
    renderFullApp("/profile");

    expect(await screen.findByRole("heading", { level: 1, name: "My Profile" })).toBeInTheDocument();
    expect(await screen.findByText("dr.refresh@hospital.org")).toBeInTheDocument();

    // Sign out from ProfilePage confirm dialog -> lands on public homepage "/"
    await user.click(screen.getByRole("button", { name: /sign out of this session/i }));
    const dialog = screen.getByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: /^sign out$/i }));

    await waitFor(() =>
      expect(
        screen.getByRole("heading", {
          level: 1,
          name: /compassionate, organized healthcare for every visit/i,
        }),
      ).toBeInTheDocument(),
    );
  });
});
