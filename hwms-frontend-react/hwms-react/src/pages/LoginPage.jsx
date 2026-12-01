import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { Alert, Spinner } from "../components/ui";
import { APP_NAME, APP_SUBTITLE } from "../config";

const REMEMBER_KEY = "hwms_remembered_username"; // username only, never a secret

const NOTICES = {
  expired: ["warning", "Your session has expired. Please sign in again."],
  logout: ["info", "You have been signed out."],
};

function readRemembered() {
  try { return localStorage.getItem(REMEMBER_KEY) || ""; } catch { return ""; }
}

export default function LoginPage() {
  const { user, login, reason } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const remembered = readRemembered();

  const [username, setUsername] = useState(remembered);
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(Boolean(remembered));
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);

  if (user) return <Navigate to="/dashboard" replace />;

  const why = location.state?.reason || reason;
  const notice = !message && NOTICES[why];

  async function submit(event) {
    event.preventDefault();
    setMessage(null);
    const next = {};
    if (!username.trim()) next.username = "Enter your username.";
    if (!password) next.password = "Enter your password.";
    setErrors(next);
    if (Object.keys(next).length) return;

    setBusy(true);
    try {
      await login(username.trim(), password);
      try {
        if (remember) localStorage.setItem(REMEMBER_KEY, username.trim());
        else localStorage.removeItem(REMEMBER_KEY);
      } catch { /* storage unavailable: sign-in still works */ }
      navigate("/dashboard", { replace: true });
    } catch (error) {
      setMessage(error.status === 401 ? "Invalid username or password." : error.message);
      setPassword("");
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <div className="login-card">
        <section className="login-brand" aria-label={APP_SUBTITLE}>
          <span className="brand-logo"><i className="bi bi-heart-pulse" aria-hidden="true" /></span>
          <h1>Hospital Workflow and Management System</h1>
          <p>Manage patients, laboratory work and daily hospital operations from one secure place.</p>
          <span className="pill"><i className="bi bi-shield-check" aria-hidden="true" /> {APP_NAME} staff access</span>
        </section>

        <section className="login-form">
          <h2>Welcome back</h2>
          <p className="sub">Sign in to open your workspace.</p>

          {message && <div style={{ marginBottom: 16 }}><Alert>{message}</Alert></div>}
          {notice && <div style={{ marginBottom: 16 }}><Alert type={notice[0]}>{notice[1]}</Alert></div>}

          <form onSubmit={submit} noValidate>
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
        </section>
      </div>
    </main>
  );
}
