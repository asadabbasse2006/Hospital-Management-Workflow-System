import { useState } from "react";
import { useAuth } from "../auth/AuthContext";
import AppShell from "../components/AppShell";
import { useToast } from "../components/Toast";
import { Alert, ConfirmDialog, StatusBadge } from "../components/ui";
import { initials } from "../lib/format";

export default function ProfilePage() {
  const { user, logout, refresh } = useAuth();
  const toast = useToast();
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleRefresh() {
    setBusy(true);
    setError("");
    try {
      await refresh();
      toast.success("Session details refreshed.");
    } catch (e) {
      setError(e.message || "Unable to refresh profile.");
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    setBusy(true);
    setError("");
    try {
      await logout();
    } catch (e) {
      if (!e.redirecting) setError(e.message || "Unable to sign out.");
      setBusy(false);
    }
  }

  return (
    <AppShell
      title="My Profile"
      subtitle="Authenticated staff account and active session"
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

      {confirmSignOut && (
        <ConfirmDialog
          title="Sign out?"
          message="This will revoke your current server session and return you to the login screen."
          confirmLabel="Sign out"
          danger
          busy={busy}
          error={error}
          onConfirm={handleLogout}
          onCancel={() => setConfirmSignOut(false)}
        />
      )}
    </AppShell>
  );
}

