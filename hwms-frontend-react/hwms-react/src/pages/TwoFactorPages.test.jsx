import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LoginPage from "./LoginPage";
import ProfilePage from "./ProfilePage";
import { ToastProvider } from "../components/Toast";

const mockAuth = {
  user: null,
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

describe("2FA Frontend Flows", () => {
  afterEach(() => {
    cleanup();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.user = null;
    mockAuth.reason = null;
  });

  it("transitions LoginPage to OTP stage when login requires 2FA and verifies code", async () => {
    mockAuth.login.mockResolvedValueOnce({
      requires2fa: true,
      challenge: {
        requires_2fa: true,
        challenge_id: "challenge-xyz-123",
        method: "email",
        masked_destination: "dr***@hospital.org",
        expires_in_seconds: 600,
        resend_cooldown_seconds: 60,
        resends_remaining: 3,
      },
    });
    mockAuth.verify2fa.mockResolvedValueOnce({ id: 1, username: "dr.ali", role: "Doctor" });

    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "dr.ali" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "SecretPass!123" } });
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => expect(screen.getByText("Two-Factor Verification")).toBeInTheDocument());
    expect(screen.getAllByText(/dr\*\*\*@hospital\.org/).length).toBeGreaterThanOrEqual(1);

    fireEvent.change(screen.getByLabelText("Verification Code"), { target: { value: "482910" } });
    fireEvent.click(screen.getByRole("button", { name: /verify & sign in/i }));

    await waitFor(() =>
      expect(mockAuth.verify2fa).toHaveBeenCalledWith("challenge-xyz-123", "482910", "dr.ali"),
    );
  });

  it("allows returning back from OTP stage to credentials stage", async () => {
    mockAuth.login.mockResolvedValueOnce({
      requires2fa: true,
      challenge: {
        requires_2fa: true,
        challenge_id: "challenge-xyz-123",
        method: "email",
        masked_destination: "dr***@hospital.org",
        expires_in_seconds: 600,
        resend_cooldown_seconds: 0,
        resends_remaining: 2,
      },
    });

    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "dr.ali" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "SecretPass!123" } });
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => expect(screen.getByText("Two-Factor Verification")).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /back to login/i }));

    expect(screen.getByText("Welcome back")).toBeInTheDocument();
  });

  it("renders 2FA status on ProfilePage and supports enabling 2FA", async () => {
    mockAuth.user = {
      id: 4,
      username: "dr.ali",
      full_name: "Dr. Ali",
      role: "Doctor",
      department_id: 2,
    };

    api
      .mockResolvedValueOnce({
        is_2fa_enabled: false,
        method: "email",
        email: "dr.ali@hospital.org",
        email_verified: true,
        pending_email: null,
        two_factor_enabled_at: null,
      })
      .mockResolvedValueOnce({
        is_2fa_enabled: true,
        method: "email",
        email: "dr.ali@hospital.org",
        email_verified: true,
        pending_email: null,
        two_factor_enabled_at: "2026-12-06T10:00:00Z",
      });

    render(
      <MemoryRouter>
        <ToastProvider>
          <ProfilePage />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText("dr.ali@hospital.org")).toBeInTheDocument());
    expect(screen.getByText("2FA Disabled")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /enable 2fa/i }));
    fireEvent.change(screen.getByLabelText(/current password/i), {
      target: { value: "SecretPass!123" },
    });
    const submitBtns = screen.getAllByRole("button", { name: /enable 2fa/i });
    fireEvent.click(submitBtns[submitBtns.length - 1]);

    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/auth/2fa/enable", {
        method: "POST",
        body: { current_password: "SecretPass!123", method: "email" },
      }),
    );
    await waitFor(() => expect(screen.getByText("2FA Enabled")).toBeInTheDocument());
  });

  it("handles LoginPage resend OTP and credential/OTP failure messages", async () => {
    mockAuth.login.mockResolvedValueOnce({
      requires2fa: true,
      challenge: {
        requires_2fa: true,
        challenge_id: "challenge-resend-1",
        method: "email",
        masked_destination: "dr***@hospital.org",
        expires_in_seconds: 600,
        resend_cooldown_seconds: 0,
        resends_remaining: 2,
      },
    });
    mockAuth.resend2fa.mockResolvedValueOnce({
      challenge_id: "challenge-resend-1",
      masked_destination: "dr***@hospital.org",
      expires_in_seconds: 600,
      resend_cooldown_seconds: 60,
      resends_remaining: 1,
      message: "A new verification code has been sent to your email address.",
    });
    mockAuth.verify2fa.mockRejectedValueOnce(new Error("Invalid or expired verification code."));

    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );

    fireEvent.change(screen.getByLabelText("Username"), { target: { value: "dr.ali" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "SecretPass!123" } });
    fireEvent.click(screen.getByRole("button", { name: /sign in/i }));

    await waitFor(() => expect(screen.getByText("Two-Factor Verification")).toBeInTheDocument());

    fireEvent.click(screen.getByRole("button", { name: /resend code/i }));
    await waitFor(() => expect(mockAuth.resend2fa).toHaveBeenCalledWith("challenge-resend-1"));
    expect(screen.getByText(/new verification code has been sent/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Verification Code"), { target: { value: "000000" } });
    fireEvent.click(screen.getByRole("button", { name: /verify & sign in/i }));
    await waitFor(() => expect(screen.getByText("Invalid or expired verification code.")).toBeInTheDocument());
  });

  it("supports email verification and disabling 2FA on ProfilePage", async () => {
    mockAuth.user = {
      id: 4,
      username: "dr.ali",
      full_name: "Dr. Ali",
      role: "Doctor",
      department_id: 2,
    };

    api
      .mockResolvedValueOnce({
        is_2fa_enabled: true,
        method: "email",
        email: "old@hospital.org",
        email_verified: true,
        pending_email: null,
        two_factor_enabled_at: "2026-12-06T10:00:00Z",
      })
      .mockResolvedValueOnce({
        challenge_id: "email-chal-1",
        masked_destination: "ne***@hospital.org",
        expires_in_seconds: 600,
        resend_cooldown_seconds: 60,
        message: "Verification code sent to your email address.",
      })
      .mockResolvedValueOnce({
        is_2fa_enabled: true,
        method: "email",
        email: "new@hospital.org",
        email_verified: true,
        pending_email: null,
        two_factor_enabled_at: "2026-12-06T10:00:00Z",
      })
      .mockResolvedValueOnce({
        is_2fa_enabled: false,
        method: "email",
        email: "new@hospital.org",
        email_verified: true,
        pending_email: null,
        two_factor_enabled_at: null,
      });

    render(
      <MemoryRouter>
        <ToastProvider>
          <ProfilePage />
        </ToastProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByText("old@hospital.org")).toBeInTheDocument());
    expect(screen.getByText("2FA Enabled")).toBeInTheDocument();

    // Email verification flow
    fireEvent.click(screen.getByRole("button", { name: /change verified email/i }));
    fireEvent.change(screen.getByLabelText(/^email address/i), { target: { value: "new@hospital.org" } });
    fireEvent.change(screen.getByLabelText(/^current password/i), { target: { value: "SecretPass!123" } });
    fireEvent.click(screen.getByRole("button", { name: /send verification code/i }));

    await waitFor(() => expect(screen.getByLabelText(/^verification code/i)).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText(/^verification code/i), { target: { value: "654321" } });
    fireEvent.click(screen.getByRole("button", { name: /verify email/i }));

    await waitFor(() => expect(screen.getByText("new@hospital.org")).toBeInTheDocument());

    // Disable 2FA flow
    fireEvent.click(screen.getByRole("button", { name: /disable 2fa/i }));
    fireEvent.change(screen.getByLabelText(/^current password/i), { target: { value: "SecretPass!123" } });
    const disableButtons = screen.getAllByRole("button", { name: /disable 2fa/i });
    fireEvent.click(disableButtons[disableButtons.length - 1]);

    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/auth/2fa/disable", {
        method: "POST",
        body: { current_password: "SecretPass!123" },
      }),
    );
    await waitFor(() => expect(screen.getByText("2FA Disabled")).toBeInTheDocument());
  });
});
