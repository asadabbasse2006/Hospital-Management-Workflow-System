import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api/client";
import { useAuth } from "../auth/AuthContext";
import AppShell from "../components/AppShell";
import { useToast } from "../components/Toast";
import { Alert, ConfirmDialog, Field, LoadingBlock, Modal, Spinner, StatusBadge } from "../components/ui";
import { formatDateTime, initials } from "../lib/format";

const EMAIL_FORMAT_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function PasswordField({
  label,
  htmlFor,
  value,
  onChange,
  required = false,
  error,
  hint,
  autoFocus = false,
  disabled = false,
  autoComplete = "current-password",
  inputRef,
}) {
  const autoId = useId();
  const inputId = htmlFor || autoId;
  const [showPassword, setShowPassword] = useState(false);
  const errorId = `${inputId}-error`;
  const hintId = `${inputId}-hint`;
  const describedBy = [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(" ") || undefined;

  return (
    <div className="field">
      <label htmlFor={inputId}>
        {label}
        {required && <span className="req-star" aria-hidden="true"> *</span>}
      </label>
      <div className="pw-wrap">
        <input
          ref={inputRef}
          id={inputId}
          type={showPassword ? "text" : "password"}
          className={`input${error ? " has-error" : ""}`}
          autoComplete={autoComplete}
          value={value}
          onChange={onChange}
          autoFocus={autoFocus}
          disabled={disabled}
          aria-required={required ? "true" : undefined}
          aria-invalid={error ? "true" : undefined}
          aria-describedby={describedBy}
        />
        <button
          type="button"
          className="pw-toggle"
          onClick={() => setShowPassword((prev) => !prev)}
          disabled={disabled}
          aria-label={showPassword ? "Hide password" : "Show password"}
          aria-pressed={showPassword}
        >
          <i className={`bi ${showPassword ? "bi-eye-slash" : "bi-eye"}`} aria-hidden="true" />
        </button>
      </div>
      {error && <span className="field-error" id={errorId} role="alert">{error}</span>}
      {hint && <small className="field-hint" id={hintId}>{hint}</small>}
    </div>
  );
}

export function EmailVerificationModal({ initialEmail = "", onClose, onVerified }) {
  const toast = useToast();
  const [emailInput, setEmailInput] = useState(initialEmail);
  const [emailPassword, setEmailPassword] = useState("");
  const [emailChallenge, setEmailChallenge] = useState(null);
  const [emailOtp, setEmailOtp] = useState("");
  const [modalError, setModalError] = useState("");
  const [infoMessage, setInfoMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const emailFieldRef = useRef(null);
  const otpFieldRef = useRef(null);
  const previousStageRef = useRef("request");

  const handleClose = useCallback(() => {
    if (busy) return;
    onClose();
  }, [busy, onClose]);

  // Move focus once when transitioning between email-entry stage and OTP stage.
  useEffect(() => {
    const stage = emailChallenge ? "otp" : "request";
    if (previousStageRef.current !== stage) {
      previousStageRef.current = stage;
      if (stage === "otp") {
        otpFieldRef.current?.focus();
      } else {
        emailFieldRef.current?.focus();
      }
    }
  }, [emailChallenge]);

  async function handleRequestEmailCode(event) {
    event.preventDefault();
    setModalError("");
    setInfoMessage("");

    const trimmedEmail = emailInput.trim();
    if (!trimmedEmail || !EMAIL_FORMAT_REGEX.test(trimmedEmail)) {
      setModalError("Enter a valid email address.");
      return;
    }
    if (!emailPassword) {
      setModalError("Enter your current password to confirm.");
      return;
    }

    setBusy(true);
    try {
      const res = await api("/auth/email/verification-request", {
        method: "POST",
        body: { email: trimmedEmail, current_password: emailPassword },
      });
      setEmailChallenge(res);
      setEmailPassword("");
      setEmailOtp("");
      const sentMsg = res.message || `Verification code sent to ${res.masked_destination}.`;
      setInfoMessage(sentMsg);
      toast.success(`Verification code sent to ${res.masked_destination}.`);
    } catch (e) {
      if (!e.redirecting) setModalError(e.message || "Unable to send verification code.");
    } finally {
      setBusy(false);
    }
  }

  async function handleVerifyEmailOtp(event) {
    event.preventDefault();
    setModalError("");
    const trimmedOtp = emailOtp.trim();
    if (!trimmedOtp) {
      setModalError("Enter the verification code from your email.");
      return;
    }

    setBusy(true);
    try {
      const updated = await api("/auth/email/verify", {
        method: "POST",
        body: { challenge_id: emailChallenge.challenge_id, otp: trimmedOtp },
      });
      toast.success("Email address verified successfully.");
      onVerified(updated);
    } catch (e) {
      if (!e.redirecting) setModalError(e.message || "Invalid or expired verification code.");
      setEmailOtp("");
      setBusy(false);
    }
  }

  function handleBackToEmailStep() {
    if (busy) return;
    setEmailChallenge(null);
    setEmailOtp("");
    setModalError("");
    setInfoMessage("");
  }

  return (
    <Modal
      title={emailChallenge ? "Enter Email Verification Code" : "Verify Security Email Address"}
      subtitle={
        emailChallenge
          ? `Enter the one-time code sent to ${emailChallenge.masked_destination}.`
          : "Confirm your current password to send a verification code to your email."
      }
      onClose={handleClose}
      busy={busy}
      size="sm"
    >
      <Alert>{modalError}</Alert>
      {infoMessage && !modalError && <Alert type="info">{infoMessage}</Alert>}

      {!emailChallenge ? (
        <form onSubmit={handleRequestEmailCode} noValidate>
          <Field label="Email address" htmlFor="profile-security-email" required>
            <input
              ref={emailFieldRef}
              id="profile-security-email"
              type="email"
              className="input"
              autoComplete="email"
              value={emailInput}
              onChange={(e) => setEmailInput(e.target.value)}
              placeholder="staff@hospital.example.com"
              disabled={busy}
              autoFocus
            />
          </Field>

          <PasswordField
            label="Current password"
            htmlFor="profile-security-email-password"
            value={emailPassword}
            onChange={(e) => setEmailPassword(e.target.value)}
            disabled={busy}
            required
          />

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 16 }}>
            <button type="button" className="btn btn-light" onClick={handleClose} disabled={busy}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy && <Spinner small />} Send verification code
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleVerifyEmailOtp} noValidate>
          <Field
            label="Verification code"
            htmlFor="profile-security-email-otp"
            hint="Enter the 6-digit code from your inbox."
            required
          >
            <input
              ref={otpFieldRef}
              id="profile-security-email-otp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={10}
              className="input"
              value={emailOtp}
              onChange={(e) => setEmailOtp(e.target.value.replace(/\s+/g, ""))}
              disabled={busy}
              autoFocus
            />
          </Field>

          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 16 }}>
            <button
              type="button"
              className="btn btn-light"
              onClick={handleBackToEmailStep}
              disabled={busy}
            >
              Change email
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy && <Spinner small />} Verify email
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export function TwoFactorToggleModal({ action, verifiedEmail, onClose, onUpdated }) {
  const toast = useToast();
  const [password, setPassword] = useState("");
  const [modalError, setModalError] = useState("");
  const [busy, setBusy] = useState(false);

  const handleClose = useCallback(() => {
    if (busy) return;
    onClose();
  }, [busy, onClose]);

  async function handleSubmit(event) {
    event.preventDefault();
    setModalError("");
    if (!password) {
      setModalError("Enter your current password to continue.");
      return;
    }

    setBusy(true);
    try {
      const endpoint = action === "enable" ? "/auth/2fa/enable" : "/auth/2fa/disable";
      const body =
        action === "enable"
          ? { current_password: password, method: "email" }
          : { current_password: password };
      const updated = await api(endpoint, { method: "POST", body });
      toast.success(
        action === "enable"
          ? "Two-factor authentication has been enabled."
          : "Two-factor authentication has been disabled.",
      );
      onUpdated(updated);
    } catch (e) {
      if (!e.redirecting) setModalError(e.message || "Unable to update 2FA settings.");
      setPassword("");
      setBusy(false);
    }
  }

  return (
    <Modal
      title={action === "enable" ? "Enable Two-Factor Authentication" : "Disable Two-Factor Authentication"}
      subtitle={
        action === "enable"
          ? `Login codes will be sent to ${verifiedEmail}.`
          : "Disabling 2FA removes the email verification step at login."
      }
      onClose={handleClose}
      busy={busy}
      size="sm"
    >
      <Alert>{modalError}</Alert>
      {action === "disable" && (
        <Alert type="warning">
          Your account will only be protected by your password if you disable two-factor authentication.
        </Alert>
      )}
      <form onSubmit={handleSubmit} noValidate>
        <PasswordField
          label="Current password"
          htmlFor="profile-twofa-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          disabled={busy}
          autoFocus
          required
        />

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 16 }}>
          <button type="button" className="btn btn-light" onClick={handleClose} disabled={busy}>
            Cancel
          </button>
          <button
            type="submit"
            className={`btn ${action === "disable" ? "btn-danger" : "btn-primary"}`}
            disabled={busy}
          >
            {busy && <Spinner small />}
            {action === "enable" ? "Enable 2FA" : "Disable 2FA"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export default function ProfilePage() {
  const { user, logout, refresh } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // 2FA & Email Verification state
  const [secStatus, setSecStatus] = useState(null);
  const [secLoading, setSecLoading] = useState(true);
  const [secError, setSecError] = useState("");

  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [twoFaAction, setTwoFaAction] = useState(null); // "enable" | "disable" | null

  const loadSecurityStatus = useCallback(async () => {
    setSecLoading(true);
    setSecError("");
    try {
      const data = await api("/auth/2fa/status");
      setSecStatus(data);
    } catch (e) {
      if (!e.redirecting) setSecError(e.message || "Unable to load two-factor authentication status.");
    } finally {
      setSecLoading(false);
    }
  }, []);

  useEffect(() => {
    loadSecurityStatus();
  }, [loadSecurityStatus]);

  async function handleRefresh() {
    setBusy(true);
    setError("");
    try {
      await refresh();
      await loadSecurityStatus();
      toast.success("Session and security details refreshed.");
    } catch (e) {
      setError(e.message || "Unable to refresh profile.");
    } finally {
      setBusy(false);
    }
  }

  const handleLogout = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      await logout();
      navigate("/", { replace: true });
    } catch (e) {
      if (!e.redirecting) setError(e.message || "Unable to sign out.");
      setBusy(false);
    }
  }, [logout, navigate]);

  const closeEmailModal = useCallback(() => {
    setEmailModalOpen(false);
  }, []);

  const handleEmailVerified = useCallback((updatedStatus) => {
    setSecStatus(updatedStatus);
    setEmailModalOpen(false);
  }, []);

  const closeTwoFaModal = useCallback(() => {
    setTwoFaAction(null);
  }, []);

  const handleTwoFaUpdated = useCallback((updatedStatus) => {
    setSecStatus(updatedStatus);
    setTwoFaAction(null);
  }, []);

  const closeSignOutConfirm = useCallback(() => {
    setConfirmSignOut(false);
  }, []);

  return (
    <AppShell
      title="My Profile"
      subtitle="Authenticated staff account, security settings, and active session"
      actions={
        <button type="button" className="btn btn-light" onClick={handleRefresh} disabled={busy}>
          <i className="bi bi-arrow-clockwise" aria-hidden="true" /> Refresh session
        </button>
      }
    >
      <Alert>{error}</Alert>

      <div className="grid-2">
        <section className="card">
          <div className="card-head">
            <div className="person">
              <span className="avatar" style={{ width: 48, height: 48, fontSize: 16 }}>
                {initials(user.full_name || user.username)}
              </span>
              <div>
                <h2>{user.full_name || user.username}</h2>
                <p>@{user.username}</p>
              </div>
            </div>
            <StatusBadge value="Active" />
          </div>

          <dl className="detail-list">
            <div>
              <dt>Staff ID</dt>
              <dd>#{user.id}</dd>
            </div>
            <div>
              <dt>Role</dt>
              <dd><span className="badge badge-role">{user.role}</span></dd>
            </div>
            <div>
              <dt>Username</dt>
              <dd>{user.username}</dd>
            </div>
            <div>
              <dt>Department ID</dt>
              <dd>{user.department_id ?? "Not assigned"}</dd>
            </div>
          </dl>
        </section>

        <section className="card">
          <div className="card-head">
            <div>
              <h2>Security &amp; Session</h2>
              <p>Server-side session cookie with CSRF protection</p>
            </div>
          </div>

          <Alert type="info">
            Password changes and account lockouts are managed centrally by a System Administrator via User Management.
          </Alert>

          <div style={{ marginTop: 16, display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button type="button" className="btn btn-danger" onClick={() => setConfirmSignOut(true)}>
              <i className="bi bi-box-arrow-right" aria-hidden="true" /> Sign out of this session
            </button>
          </div>
        </section>
      </div>

      <section className="card">
        <div className="card-head">
          <div>
            <h2>Email &amp; Two-Factor Authentication (2FA)</h2>
            <p>Protect your staff account with an email one-time verification code at sign-in</p>
          </div>
          {secStatus && (
            <StatusBadge
              value={secStatus.is_2fa_enabled ? "2FA Enabled" : "2FA Disabled"}
              tone={secStatus.is_2fa_enabled ? "success" : "neutral"}
            />
          )}
        </div>

        <Alert>{secError}</Alert>

        {secLoading ? (
          <LoadingBlock text="Loading two-factor authentication settings..." />
        ) : secStatus ? (
          <>
            <dl className="detail-list">
              <div>
                <dt>Security Email</dt>
                <dd>
                  {secStatus.email ? (
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span>{secStatus.email}</span>
                      <StatusBadge
                        value={secStatus.email_verified ? "Verified" : "Unverified"}
                        tone={secStatus.email_verified ? "success" : "warning"}
                      />
                    </span>
                  ) : (
                    <span style={{ color: "var(--muted)" }}>No email verified yet</span>
                  )}
                  {secStatus.pending_email && secStatus.pending_email !== secStatus.email && (
                    <span className="cell-sub">Pending verification: {secStatus.pending_email}</span>
                  )}
                </dd>
              </div>
              <div>
                <dt>2FA Method</dt>
                <dd>
                  {secStatus.is_2fa_enabled
                    ? `Email OTP (Enabled ${secStatus.two_factor_enabled_at ? formatDateTime(secStatus.two_factor_enabled_at) : ""})`
                    : "Not enabled"}
                </dd>
              </div>
            </dl>

            {!secStatus.email_verified && (
              <div style={{ marginTop: 16 }}>
                <Alert type="warning">
                  Verify your email address before enabling two-factor authentication.
                </Alert>
              </div>
            )}

            <div style={{ marginTop: 16, display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-light"
                onClick={() => setEmailModalOpen(true)}
              >
                <i className="bi bi-envelope-check" aria-hidden="true" />{" "}
                {secStatus.email_verified ? "Change verified email" : "Verify email address"}
              </button>

              {!secStatus.is_2fa_enabled ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setTwoFaAction("enable")}
                  disabled={!secStatus.email_verified}
                >
                  <i className="bi bi-shield-lock" aria-hidden="true" /> Enable 2FA
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => setTwoFaAction("disable")}
                >
                  <i className="bi bi-shield-slash" aria-hidden="true" /> Disable 2FA
                </button>
              )}
            </div>
          </>
        ) : null}
      </section>

      {emailModalOpen && (
        <EmailVerificationModal
          initialEmail={secStatus?.pending_email || secStatus?.email || ""}
          onClose={closeEmailModal}
          onVerified={handleEmailVerified}
        />
      )}

      {twoFaAction && (
        <TwoFactorToggleModal
          action={twoFaAction}
          verifiedEmail={secStatus?.email || ""}
          onClose={closeTwoFaModal}
          onUpdated={handleTwoFaUpdated}
        />
      )}

      {confirmSignOut && (
        <ConfirmDialog
          title="Sign out?"
          message="This will revoke your current server session and return you to the hospital homepage."
          confirmLabel="Sign out"
          danger
          busy={busy}
          error={error}
          onConfirm={handleLogout}
          onCancel={closeSignOutConfirm}
        />
      )}
    </AppShell>
  );
}
