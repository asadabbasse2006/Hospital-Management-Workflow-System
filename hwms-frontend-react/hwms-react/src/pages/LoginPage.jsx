import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { Alert, LoadingBlock, Spinner } from "../components/ui";
import { APP_NAME, APP_SUBTITLE } from "../config";

const REMEMBER_KEY = "hwms_remembered_username"; // username only, never a secret

const NOTICES = {
  expired: ["warning", "Your session has expired. Please sign in again."],
  logout: ["info", "You have been signed out."],
};

function readRemembered() {
  try { return localStorage.getItem(REMEMBER_KEY) || ""; } catch { return ""; }
}

function formatCountdown(seconds) {
  const safe = Math.max(0, Number(seconds) || 0);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export default function LoginPage() {
  const { user, status, login, verify2fa, resend2fa, refresh, reason } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const remembered = readRemembered();

  const [username, setUsername] = useState(remembered);
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(Boolean(remembered));
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState(null);
  const [infoNotice, setInfoNotice] = useState(null);
  const [busy, setBusy] = useState(false);

  // Stage 2 (2FA OTP challenge) state
  const [challenge, setChallenge] = useState(null);
  const [otp, setOtp] = useState("");
  const [otpError, setOtpError] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [expiresIn, setExpiresIn] = useState(0);
  const [resending, setResending] = useState(false);

  useEffect(() => {
    if (status === "unknown") {
      refresh?.();
    }
  }, [status, refresh]);

  useEffect(() => {
    if (!challenge) return undefined;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
      setExpiresIn((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [challenge]);

  if (status === "unknown" || status === "loading") {
    return (
      <div className="boot">
        <LoadingBlock text="Checking your session..." />
      </div>
    );
  }

  if (user) return <Navigate to="/dashboard" replace />;

  const why = location.state?.reason || reason;
  const notice = !message && !infoNotice && !challenge && NOTICES[why];

  function persistRememberedUsername(name) {
    try {
      if (remember) localStorage.setItem(REMEMBER_KEY, name);
      else localStorage.removeItem(REMEMBER_KEY);
    } catch { /* storage unavailable: sign-in still works */ }
  }

  async function submitCredentials(event) {
    event.preventDefault();
    setMessage(null);
    setInfoNotice(null);
    const next = {};
    if (!username.trim()) next.username = "Enter your username.";
    if (!password) next.password = "Enter your password.";
    setErrors(next);
    if (Object.keys(next).length) return;

    setBusy(true);
    try {
      const result = await login(username.trim(), password);
      if (result?.requires2fa && result.challenge) {
        setPassword("");
        setChallenge(result.challenge);
        setOtp("");
        setOtpError("");
        setCooldown(result.challenge.resend_cooldown_seconds || 0);
        setExpiresIn(result.challenge.expires_in_seconds || 0);
        setInfoNotice(`A verification code has been sent to ${result.challenge.masked_destination}.`);
        setBusy(false);
        return;
      }

      persistRememberedUsername(username.trim());
      navigate("/dashboard", { replace: true });
    } catch (error) {
      setMessage(error.status === 401 ? "Invalid username or password." : error.message);
      setPassword("");
      setBusy(false);
    }
  }

  async function submitOtp(event) {
    event.preventDefault();
    setMessage(null);
    setInfoNotice(null);

    const cleanedOtp = otp.trim();
    if (!cleanedOtp) {
      setOtpError("Enter the verification code sent to your email.");
      return;
    }
    if (expiresIn <= 0) {
      setOtpError("This verification code has expired. Request a new code or sign in again.");
      return;
    }

    setOtpError("");
    setBusy(true);
    try {
      await verify2fa(challenge.challenge_id, cleanedOtp, username.trim());
      persistRememberedUsername(username.trim());
      navigate("/dashboard", { replace: true });
    } catch (error) {
      setMessage(error.message || "Invalid or expired verification code.");
      setOtp("");
      setBusy(false);
    }
  }

  async function handleResend() {
    if (!challenge || resending || cooldown > 0) return;
    setMessage(null);
    setInfoNotice(null);
    setOtpError("");
    setResending(true);
    try {
      const updated = await resend2fa(challenge.challenge_id);
      setChallenge((prev) => ({ ...prev, ...updated }));
      setOtp("");
      setCooldown(updated.resend_cooldown_seconds ?? 60);
      setExpiresIn(updated.expires_in_seconds ?? 600);
      setInfoNotice(updated.message || `A new verification code was sent to ${updated.masked_destination}.`);
    } catch (error) {
      setMessage(error.message || "Unable to resend verification code.");
    } finally {
      setResending(false);
    }
  }

  function handleBackToLogin() {
    setChallenge(null);
    setOtp("");
    setOtpError("");
    setPassword("");
    setMessage(null);
    setInfoNotice(null);
    setCooldown(0);
    setExpiresIn(0);
  }

  return (
    <main className="login-page">
      <div className="login-card">
        <section className="login-brand" aria-label={APP_SUBTITLE}>
          <Link to="/" className="login-back-link">
            <i className="bi bi-arrow-left" aria-hidden="true" />
            <span>Back to hospital homepage</span>
          </Link>
          <span className="brand-logo"><i className="bi bi-heart-pulse" aria-hidden="true" /></span>
          <h1>Hospital Workflow and Management System</h1>
          <p>Manage patients, laboratory work and daily hospital operations from one secure place.</p>
          <span className="pill"><i className="bi bi-shield-check" aria-hidden="true" /> {APP_NAME} staff access</span>
        </section>

        <section className="login-form">
          {!challenge ? (
            <>
              <h2>Welcome back</h2>
              <p className="sub">Sign in to open your workspace.</p>

              {message && <div style={{ marginBottom: 16 }}><Alert>{message}</Alert></div>}
              {notice && <div style={{ marginBottom: 16 }}><Alert type={notice[0]}>{notice[1]}</Alert></div>}

              <form onSubmit={submitCredentials} noValidate>
                <div className="field">
                  <label htmlFor="username">Username</label>
                  <input id="username" className={`input${errors.username ? " has-error" : ""}`} autoComplete="username" autoCapitalize="none" spellCheck="false"
                    autoFocus={!remembered} value={username} onChange={(e) => setUsername(e.target.value)} aria-invalid={Boolean(errors.username)} />
                  {errors.username && <span className="field-error">{errors.username}</span>}
                </div>
                <div className="field">
                  <label htmlFor="password">Password</label>
                  <div className="pw-wrap">
                    <input id="password" className={`input${errors.password ? " has-error" : ""}`} type={showPassword ? "text" : "password"} autoComplete="current-password"
                      autoFocus={Boolean(remembered)} value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={Boolean(errors.password)} />
                    <button type="button" className="pw-toggle" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword}>
                      <i className={`bi ${showPassword ? "bi-eye-slash" : "bi-eye"}`} />
                    </button>
                  </div>
                  {errors.password && <span className="field-error">{errors.password}</span>}
                </div>
                <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember username on this device</label>
                <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
                  {busy && <Spinner small />} {busy ? "Signing in..." : "Sign in"}
                </button>
              </form>
              <p className="login-note">Forgot your password? Contact your system administrator.</p>
            </>
          ) : (
            <>
              <h2>Two-Factor Verification</h2>
              <p className="sub">
                Enter the one-time code sent to <strong>{challenge.masked_destination}</strong>.
              </p>

              {message && <div style={{ marginBottom: 16 }}><Alert>{message}</Alert></div>}
              {infoNotice && <div style={{ marginBottom: 16 }}><Alert type="info">{infoNotice}</Alert></div>}

              <form onSubmit={submitOtp} noValidate>
                <div className="field">
                  <label htmlFor="otp-code">Verification Code</label>
                  <input
                    id="otp-code"
                    className={`input${otpError ? " has-error" : ""}`}
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={10}
                    autoFocus
                    placeholder="Enter 6-digit code"
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\s+/g, ""))}
                    aria-invalid={Boolean(otpError)}
                  />
                  <span className="field-hint">
                    {expiresIn > 0
                      ? `Code expires in ${formatCountdown(expiresIn)}. Single use only.`
                      : "Code has expired. Request a new code or sign in again."}
                  </span>
                  {otpError && <span className="field-error">{otpError}</span>}
                </div>

                <button type="submit" className="btn btn-primary btn-block" disabled={busy || expiresIn <= 0}>
                  {busy && <Spinner small />} {busy ? "Verifying..." : "Verify & Sign in"}
                </button>

                <div style={{ display: "flex", gap: 10, marginTop: 12, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn btn-light"
                    style={{ flex: 1 }}
                    onClick={handleResend}
                    disabled={busy || resending || cooldown > 0 || (challenge.resends_remaining !== undefined && challenge.resends_remaining <= 0)}
                  >
                    {resending && <Spinner small />}
                    {cooldown > 0
                      ? `Resend code (${cooldown}s)`
                      : challenge.resends_remaining === 0
                        ? "Resend limit reached"
                        : "Resend code"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-light"
                    onClick={handleBackToLogin}
                    disabled={busy || resending}
                  >
                    Back to login
                  </button>
                </div>
              </form>
              <p className="login-note">Never share your verification code with anyone.</p>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
