import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RequireAuth from "../components/RequireAuth";
import { ToastProvider } from "../components/Toast";
import { ALL_ROLES } from "../config";
import ProfilePage from "./ProfilePage";

const mockAuth = {
  user: null,
  status: "authenticated",
  reason: null,
  login: vi.fn(),
  verify2fa: vi.fn(),
  resend2fa: vi.fn(),
  logout: vi.fn(),
  refresh: vi.fn(),
};

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => mockAuth,
}));

vi.mock("../api/client", () => ({
  api: vi.fn(),
}));

import { api } from "../api/client";

// Authoritative HWMS roles plus extended hospital role designations
const ALL_TESTED_ROLES = [
  ...ALL_ROLES, // Admin, Receptionist, Doctor, Lab Assistant, Pathologist, Pharmacy Assistant, Printing Assistant
  "Super Admin",
  "Hospital Administrator",
  "Nurse",
  "Pharmacist",
  "Laboratory Technician",
  "Billing Staff",
];

function renderProfileRoute() {
  return render(
    <MemoryRouter initialEntries={["/profile"]}>
      <ToastProvider>
        <Routes>
          <Route
            path="/profile"
            element={
              <RequireAuth>
                <ProfilePage />
              </RequireAuth>
            }
          />
          <Route path="/dashboard" element={<div>Redirected to Dashboard</div>} />
          <Route path="/login" element={<div>Login Screen</div>} />
        </Routes>
      </ToastProvider>
    </MemoryRouter>,
  );
}

describe("Profile 2FA & Email Verification Modal Focus Retention Across All Roles", () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    api.mockReset();
    mockAuth.status = "authenticated";
    mockAuth.reason = null;
    mockAuth.user = {
      id: 42,
      username: "staff.user",
      full_name: "Staff User",
      role: "Doctor",
      department_id: 1,
    };
  });

  it("retains keyboard focus on Email and Password inputs during continuous typing without remounting or jumping to Close (X)", async () => {
    api
      .mockResolvedValueOnce({
        is_2fa_enabled: false,
        method: "email",
        email: null,
        email_verified: false,
        pending_email: null,
        two_factor_enabled_at: null,
      })
      .mockResolvedValueOnce({
        challenge_id: "email-chal-focus-1",
        masked_destination: "st***@alshifa.org",
        expires_in_seconds: 600,
        resend_cooldown_seconds: 60,
        message: "Verification code sent to your email address.",
      })
      .mockResolvedValueOnce({
        is_2fa_enabled: false,
        method: "email",
        email: "staff.member@alshifa.org",
        email_verified: true,
        pending_email: null,
        two_factor_enabled_at: null,
      });

    const user = userEvent.setup();
    renderProfileRoute();

    const triggerBtn = await screen.findByRole("button", { name: /verify email address/i });
    await user.click(triggerBtn);

    const dialog = screen.getByRole("dialog", { name: "Verify Security Email Address" });
    const closeBtn = screen.getByRole("button", { name: "Close" });
    const emailInput = screen.getByLabelText(/^Email address/i);
    const passwordInput = screen.getByLabelText(/^Current password/i);

    // 1. Initial focus must be on the Email input — NOT on the Close (X) button
    expect(document.activeElement).toBe(emailInput);
    expect(document.activeElement).not.toBe(closeBtn);

    // Capture exact DOM node references to prove neither Modal nor inputs remount
    const dialogNodeRef = dialog;
    const emailNodeRef = emailInput;
    const passwordNodeRef = passwordInput;

    // 2. Type complete email character-by-character directly into document.activeElement (no re-clicking!)
    await user.keyboard("staff.member@alshifa.org");
    expect(emailInput).toHaveValue("staff.member@alshifa.org");
    expect(document.activeElement).toBe(emailInput);
    expect(document.activeElement).not.toBe(closeBtn);
    expect(screen.getByRole("dialog", { name: "Verify Security Email Address" })).toBe(dialogNodeRef);
    expect(screen.getByLabelText(/^Email address/i)).toBe(emailNodeRef);

    // 3. Press Tab once -> focus moves cleanly from Email input to Current password input
    await user.tab();
    expect(document.activeElement).toBe(passwordInput);
    expect(screen.getByLabelText(/^Current password/i)).toBe(passwordNodeRef);

    // 4. Type complete password continuously without clicking the password field
    await user.keyboard("MyClinicalPass!2026");
    expect(passwordInput).toHaveValue("MyClinicalPass!2026");
    expect(document.activeElement).toBe(passwordInput);
    expect(document.activeElement).not.toBe(closeBtn);

    // 5. Show/Hide password toggle preserves typed value
    const showPwBtn = screen.getByRole("button", { name: "Show password" });
    await user.click(showPwBtn);
    expect(passwordInput).toHaveAttribute("type", "text");
    expect(passwordInput).toHaveValue("MyClinicalPass!2026");
    await user.click(screen.getByRole("button", { name: "Hide password" }));
    expect(passwordInput).toHaveAttribute("type", "password");

    // 6. Submit form -> transitions to OTP step and focuses OTP input automatically
    await user.click(screen.getByRole("button", { name: /send verification code/i }));
    expect(api).toHaveBeenCalledWith("/auth/email/verification-request", {
      method: "POST",
      body: { email: "staff.member@alshifa.org", current_password: "MyClinicalPass!2026" },
    });

    const otpInput = await screen.findByLabelText(/^Verification code/i);
    await waitFor(() => expect(document.activeElement).toBe(otpInput));

    // Type 6-digit OTP continuously without clicking
    await user.keyboard("741852");
    expect(otpInput).toHaveValue("741852");
    expect(document.activeElement).toBe(otpInput);

    await user.click(screen.getByRole("button", { name: /^verify email$/i }));
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/auth/email/verify", {
        method: "POST",
        body: { challenge_id: "email-chal-focus-1", otp: "741852" },
      }),
    );

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.getByText("staff.member@alshifa.org")).toBeInTheDocument();
  }, 15000);

  it("displays email format / required validation errors and API errors without clearing email or breaking subsequent typing", async () => {
    api
      .mockResolvedValueOnce({
        is_2fa_enabled: false,
        method: "email",
        email: null,
        email_verified: false,
        pending_email: null,
        two_factor_enabled_at: null,
      })
      .mockRejectedValueOnce(new Error("Current password is incorrect."));

    const user = userEvent.setup();
    renderProfileRoute();

    await user.click(await screen.findByRole("button", { name: /verify email address/i }));
    const emailInput = screen.getByLabelText(/^Email address/i);
    const passwordInput = screen.getByLabelText(/^Current password/i);

    // Invalid email format rejected client-side without clearing what user typed
    await user.keyboard("invalid-email-format");
    await user.click(screen.getByRole("button", { name: /send verification code/i }));
    expect(await screen.findByText("Enter a valid email address.")).toBeInTheDocument();
    expect(emailInput).toHaveValue("invalid-email-format");

    // Clear and type valid email continuously, omit password -> required password message
    await user.clear(emailInput);
    await user.keyboard("nurse.sara@alshifa.org");
    expect(document.activeElement).toBe(emailInput);
    await user.click(screen.getByRole("button", { name: /send verification code/i }));
    expect(await screen.findByText("Enter your current password to confirm.")).toBeInTheDocument();
    expect(emailInput).toHaveValue("nurse.sara@alshifa.org");

    // Focus password and type wrong password -> backend 403 error message displayed, email preserved
    passwordInput.focus();
    await user.keyboard("WrongPassword!1");
    expect(document.activeElement).toBe(passwordInput);
    await user.click(screen.getByRole("button", { name: /send verification code/i }));

    expect(await screen.findByText("Current password is incorrect.")).toBeInTheDocument();
    expect(emailInput).toHaveValue("nurse.sara@alshifa.org");

    // Subsequent typing in email input after API error still keeps focus
    emailInput.focus();
    await user.keyboard(".pk");
    expect(emailInput).toHaveValue("nurse.sara@alshifa.org.pk");
    expect(document.activeElement).toBe(emailInput);
  });

  it("supports repeated opening and closing via Close (X), Cancel, and Escape while restoring focus to the trigger button", async () => {
    api.mockResolvedValueOnce({
      is_2fa_enabled: false,
      method: "email",
      email: null,
      email_verified: false,
      pending_email: null,
      two_factor_enabled_at: null,
    });

    const user = userEvent.setup();
    renderProfileRoute();

    const triggerBtn = await screen.findByRole("button", { name: /verify email address/i });

    // Open #1 -> Close via X button -> focus returns to triggerBtn
    await user.click(triggerBtn);
    await user.keyboard("first@hospital.org");
    expect(screen.getByLabelText(/^Email address/i)).toHaveValue("first@hospital.org");
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(triggerBtn);

    // Open #2 -> Close via Cancel button -> fresh state and focus returns to triggerBtn
    await user.click(triggerBtn);
    expect(screen.getByLabelText(/^Email address/i)).toHaveValue("");
    await user.keyboard("second@hospital.org");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(triggerBtn);

    // Open #3 -> Close via Escape key -> focus returns to triggerBtn
    await user.click(triggerBtn);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(triggerBtn);
  });

  it("retains continuous typing focus in Enable 2FA, Disable 2FA, Change Verified Email, and Sign Out dialogs", async () => {
    api
      .mockResolvedValueOnce({
        is_2fa_enabled: false,
        method: "email",
        email: "verified@alshifa.org",
        email_verified: true,
        pending_email: null,
        two_factor_enabled_at: null,
      })
      .mockResolvedValueOnce({
        is_2fa_enabled: true,
        method: "email",
        email: "verified@alshifa.org",
        email_verified: true,
        pending_email: null,
        two_factor_enabled_at: "2026-12-14T12:00:00Z",
      })
      .mockResolvedValueOnce({
        is_2fa_enabled: false,
        method: "email",
        email: "verified@alshifa.org",
        email_verified: true,
        pending_email: null,
        two_factor_enabled_at: null,
      });

    const user = userEvent.setup();
    renderProfileRoute();

    const enableTrigger = await screen.findByRole("button", { name: /enable 2fa/i });
    await user.click(enableTrigger);

    // Enable 2FA modal: initial focus on Current password, continuous typing works
    const enablePw = screen.getByLabelText(/^Current password/i);
    expect(document.activeElement).toBe(enablePw);
    await user.keyboard("EnableSecret!123");
    expect(enablePw).toHaveValue("EnableSecret!123");
    expect(document.activeElement).toBe(enablePw);

    const enableBtns = screen.getAllByRole("button", { name: /enable 2fa/i });
    await user.click(enableBtns[enableBtns.length - 1]);
    await waitFor(() => expect(screen.getByText("2FA Enabled")).toBeInTheDocument());

    // Disable 2FA modal: initial focus on Current password, continuous typing works
    const disableTrigger = screen.getByRole("button", { name: /disable 2fa/i });
    await user.click(disableTrigger);
    const disablePw = screen.getByLabelText(/^Current password/i);
    expect(document.activeElement).toBe(disablePw);
    await user.keyboard("DisableSecret!123");
    expect(disablePw).toHaveValue("DisableSecret!123");
    expect(document.activeElement).toBe(disablePw);

    const disableBtns = screen.getAllByRole("button", { name: /disable 2fa/i });
    await user.click(disableBtns[disableBtns.length - 1]);
    await waitFor(() => expect(screen.getByText("2FA Disabled")).toBeInTheDocument());

    // Change verified email modal pre-populates existing email and allows continuous editing
    await user.click(screen.getByRole("button", { name: /change verified email/i }));
    const changeEmailInput = screen.getByLabelText(/^Email address/i);
    expect(changeEmailInput).toHaveValue("verified@alshifa.org");
    expect(document.activeElement).toBe(changeEmailInput);
    await user.clear(changeEmailInput);
    await user.keyboard("updated.email@alshifa.org");
    expect(changeEmailInput).toHaveValue("updated.email@alshifa.org");
    expect(document.activeElement).toBe(changeEmailInput);
    await user.keyboard("{Escape}");

    // Sign out confirmation dialog opens and restores focus to Sign out button on cancel
    const signOutTrigger = screen.getByRole("button", { name: /sign out of this session/i });
    await user.click(signOutTrigger);
    expect(screen.getByRole("dialog", { name: "Sign out?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(document.activeElement).toBe(signOutTrigger);
  });

  it.each(ALL_TESTED_ROLES)(
    "preserves continuous typing focus in Verify Security Email modal for role: %s",
    async (roleName) => {
      const slug = roleName.toLowerCase().replace(/[^a-z0-9]+/g, ".");
      mockAuth.user = {
        id: 100,
        username: `user.${slug}`,
        full_name: `${roleName} Staff`,
        role: roleName,
        department_id: 1,
      };

      api.mockResolvedValueOnce({
        is_2fa_enabled: false,
        method: "email",
        email: null,
        email_verified: false,
        pending_email: null,
        two_factor_enabled_at: null,
      });

      const user = userEvent.setup();
      renderProfileRoute();

      // Confirm RequireAuth granted access to /profile for this role (no redirect to /dashboard)
      const verifyBtn = await screen.findByRole("button", { name: /verify email address/i });
      expect(screen.getAllByText(roleName).length).toBeGreaterThanOrEqual(1);

      await user.click(verifyBtn);

      const emailInput = screen.getByLabelText(/^Email address/i);
      const passwordInput = screen.getByLabelText(/^Current password/i);
      const closeBtn = screen.getByRole("button", { name: "Close" });

      expect(document.activeElement).toBe(emailInput);

      const expectedEmail = `${slug}@alshifa.hospital.org`;
      await user.keyboard(expectedEmail);
      expect(emailInput).toHaveValue(expectedEmail);
      expect(document.activeElement).toBe(emailInput);
      expect(document.activeElement).not.toBe(closeBtn);

      await user.tab();
      expect(document.activeElement).toBe(passwordInput);
      await user.keyboard("RolePass!2026");
      expect(passwordInput).toHaveValue("RolePass!2026");
      expect(document.activeElement).toBe(passwordInput);
    },
    15000,
  );
});
