import React from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider, useAuth } from "./AuthContext";
import { ApiError } from "../api/client";

vi.mock("../api/client", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    api: vi.fn(),
    setCsrfToken: vi.fn(),
    clearCsrfToken: vi.fn(),
    setUnauthorizedHandler: vi.fn(),
  };
});

import { api, clearCsrfToken, setCsrfToken, setUnauthorizedHandler } from "../api/client";
import { clearReferenceCache } from "../lib/referenceCache";

vi.mock("../lib/referenceCache", () => ({ clearReferenceCache: vi.fn() }));

function Probe() {
  const auth = useAuth();
  const [error, setError] = React.useState("");
  const run = (fn) => async () => {
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    }
  };
  return (
    <div>
      <span data-testid="status">{auth.status}</span>
      <span data-testid="user">{auth.user ? `${auth.user.username}:${auth.user.role}` : "none"}</span>
      <span data-testid="reason">{auth.reason || "none"}</span>
      <span data-testid="error">{error || "none"}</span>
      <button onClick={run(() => auth.refresh())}>refresh</button>
      <button onClick={run(() => auth.login("doc", "pw"))}>login</button>
      <button onClick={run(() => auth.login("bad", "pw"))}>badlogin</button>
      <button onClick={run(() => auth.verify2fa("chal-1", "123456", "doc"))}>verify2fa</button>
      <button onClick={run(() => auth.resend2fa("chal-1"))}>resend2fa</button>
      <button onClick={run(() => auth.logout())}>logout</button>
    </div>
  );
}

function renderAuth() {
  return render(
    <AuthProvider>
      <Probe />
    </AuthProvider>,
  );
}

const doctor = { id: 7, username: "doc", role: "Doctor", full_name: "Dr. Test" };

describe("AuthContext", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("starts in unknown status with no user", () => {
    renderAuth();
    expect(screen.getByTestId("status")).toHaveTextContent("unknown");
    expect(screen.getByTestId("user")).toHaveTextContent("none");
  });

  it("registers an unauthorized handler on mount", () => {
    renderAuth();
    expect(setUnauthorizedHandler).toHaveBeenCalledTimes(1);
    expect(typeof setUnauthorizedHandler.mock.calls[0][0]).toBe("function");
  });

  it("restores the session via /auth/me on refresh", async () => {
    api.mockResolvedValueOnce(doctor);
    renderAuth();

    await act(async () => {
      screen.getByText("refresh").click();
    });

    expect(api).toHaveBeenCalledWith("/auth/me", { skipAuthRedirect: true });
    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("authed"));
    expect(screen.getByTestId("user")).toHaveTextContent("doc:Doctor");
  });

  it("marks the session anonymous when /auth/me fails with 401", async () => {
    api.mockRejectedValueOnce(new ApiError("no", 401));
    renderAuth();

    await act(async () => {
      screen.getByText("refresh").click();
    });

    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("anon"));
    expect(screen.getByTestId("reason")).toHaveTextContent("none"); // 401 clears reason
  });

  it("keeps an error reason for non-401 refresh failures", async () => {
    api.mockRejectedValueOnce(new ApiError("server down", 500));
    renderAuth();

    await act(async () => {
      screen.getByText("refresh").click();
    });

    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("anon"));
    expect(screen.getByTestId("reason")).toHaveTextContent("server down");
  });

  it("logs in, stores the CSRF token, and exposes the user", async () => {
    api.mockResolvedValueOnce({ user: doctor, csrf_token: "csrf-123" });
    renderAuth();

    await act(async () => {
      screen.getByText("login").click();
    });

    expect(api).toHaveBeenCalledWith("/auth/login", {
      method: "POST",
      body: { username: "doc", password: "pw" },
      skipCsrf: true,
      skipAuthRedirect: true,
    });
    expect(setCsrfToken).toHaveBeenCalledWith("csrf-123");
    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("authed"));
    expect(screen.getByTestId("user")).toHaveTextContent("doc:Doctor");
    expect(screen.getByTestId("reason")).toHaveTextContent("none");
  });

  it("propagates login failures without changing state", async () => {
    api.mockRejectedValueOnce(new ApiError("Invalid username or password.", 401));
    renderAuth();

    await act(async () => {
      screen.getByText("badlogin").click();
    });

    expect(setCsrfToken).not.toHaveBeenCalled();
    expect(screen.getByTestId("status")).toHaveTextContent("unknown");
    expect(screen.getByTestId("user")).toHaveTextContent("none");
    expect(screen.getByTestId("error")).toHaveTextContent("Invalid username or password.");
  });

  it("rejects a login response without a user", async () => {
    api.mockResolvedValueOnce({ csrf_token: "x" });
    renderAuth();

    await act(async () => {
      screen.getByText("login").click();
    });

    expect(screen.getByTestId("status")).toHaveTextContent("unknown");
    expect(screen.getByTestId("error")).toHaveTextContent("unexpected login response");
  });

  it("logs out via the API, clears the CSRF token, and marks anon with logout reason", async () => {
    api
      .mockResolvedValueOnce({ user: doctor, csrf_token: "t" })
      .mockResolvedValueOnce(undefined);
    renderAuth();

    await act(async () => {
      screen.getByText("login").click();
    });
    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("authed"));

    await act(async () => {
      screen.getByText("logout").click();
    });

    expect(api).toHaveBeenLastCalledWith("/auth/logout", { method: "POST" });
    expect(clearCsrfToken).toHaveBeenCalled();
    expect(screen.getByTestId("status")).toHaveTextContent("anon");
    expect(screen.getByTestId("reason")).toHaveTextContent("logout");
    expect(screen.getByTestId("user")).toHaveTextContent("none");
  });

  it("propagates logout API failures", async () => {
    api
      .mockResolvedValueOnce({ user: doctor, csrf_token: "t" })
      .mockRejectedValueOnce(new ApiError("logout failed", 500));
    renderAuth();

    await act(async () => {
      screen.getByText("login").click();
    });
    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("authed"));

    await act(async () => {
      screen.getByText("logout").click();
    });

    // failed logout must not clear the session locally
    expect(screen.getByTestId("status")).toHaveTextContent("authed");
    expect(screen.getByTestId("error")).toHaveTextContent("logout failed");
    expect(clearCsrfToken).not.toHaveBeenCalled();
  });

  it("drops to anon with 'expired' when a 401 handler fires", async () => {
    api.mockResolvedValueOnce({ user: doctor, csrf_token: "t" });
    renderAuth();

    await act(async () => {
      screen.getByText("login").click();
    });
    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("authed"));

    const handler = setUnauthorizedHandler.mock.calls[0][0];
    act(() => handler());

    expect(screen.getByTestId("status")).toHaveTextContent("anon");
    expect(screen.getByTestId("reason")).toHaveTextContent("expired");
    expect(screen.getByTestId("user")).toHaveTextContent("none");
    expect(clearReferenceCache).toHaveBeenCalled();
  });

  it("clears the reference cache on logout", async () => {
    clearReferenceCache.mockClear();
    api
      .mockResolvedValueOnce({ user: doctor, csrf_token: "t" })
      .mockResolvedValueOnce(undefined);
    renderAuth();

    await act(async () => {
      screen.getByText("login").click();
    });
    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("authed"));

    await act(async () => {
      screen.getByText("logout").click();
    });

    expect(clearReferenceCache).toHaveBeenCalled();
  });

  it("does not authenticate when login returns a 2FA challenge", async () => {
    api.mockResolvedValueOnce({
      requires_2fa: true,
      challenge_id: "chal-1",
      method: "email",
      masked_destination: "d***@hospital.org",
      expires_in_seconds: 600,
      resend_cooldown_seconds: 60,
      resends_remaining: 3,
    });
    renderAuth();

    await act(async () => {
      screen.getByText("login").click();
    });

    expect(setCsrfToken).not.toHaveBeenCalled();
    expect(screen.getByTestId("status")).toHaveTextContent("unknown");
    expect(screen.getByTestId("user")).toHaveTextContent("none");
  });

  it("completes authentication after verify2fa succeeds", async () => {
    api.mockResolvedValueOnce({ user: doctor, csrf_token: "csrf-2fa" });
    renderAuth();

    await act(async () => {
      screen.getByText("verify2fa").click();
    });

    expect(api).toHaveBeenCalledWith("/auth/verify-2fa", {
      method: "POST",
      body: { challenge_id: "chal-1", otp: "123456", username: "doc" },
      skipCsrf: true,
      skipAuthRedirect: true,
    });
    expect(setCsrfToken).toHaveBeenCalledWith("csrf-2fa");
    await waitFor(() => expect(screen.getByTestId("status")).toHaveTextContent("authed"));
    expect(screen.getByTestId("user")).toHaveTextContent("doc:Doctor");
  });

  it("calls /auth/resend-2fa cleanly", async () => {
    api.mockResolvedValueOnce({ challenge_id: "chal-1", resend_cooldown_seconds: 60 });
    renderAuth();

    await act(async () => {
      screen.getByText("resend2fa").click();
    });

    expect(api).toHaveBeenCalledWith("/auth/resend-2fa", {
      method: "POST",
      body: { challenge_id: "chal-1" },
      skipCsrf: true,
      skipAuthRedirect: true,
    });
  });
});
