import { useEffect, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { APP_NAME, APP_SUBTITLE, NAV } from "../config";
import { useAuth } from "../auth/AuthContext";
import { initials } from "../lib/format";
import { useToast } from "./Toast";

export default function AppShell({ title, subtitle, actions, children }) {
  const { user, logout } = useAuth();
  const toast = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { setOpen(false); }, [location.pathname]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  useEffect(() => { document.title = `${title} | ${APP_NAME}`; }, [title]);

  async function signOut() {
    setBusy(true);
    try {
      await logout();
      navigate("/", { replace: true });
    } catch (error) {
      if (!error.redirecting) toast.error(error.message || "Logout failed. Please try again.");
      setBusy(false);
    }
  }

  const groups = NAV.filter(
    (item) => item.key === "dashboard" || item.key === "profile" || item.roles.includes(user.role),
  ).reduce((acc, item) => {
    (acc[item.group] = acc[item.group] || []).push(item);
    return acc;
  }, {});

  return (
    <div className="app">
      <a href="#content" className="skip-link">Skip to main content</a>
      <aside className={`sidebar no-print${open ? " open" : ""}`} aria-label="Sidebar">
        <div className="brand">
          <span className="brand-logo"><i className="bi bi-heart-pulse" aria-hidden="true" /></span>
          <div><strong>{APP_NAME}</strong><small>{APP_SUBTITLE}</small></div>
        </div>
        <nav className="nav" aria-label="Main navigation">
          {Object.entries(groups).map(([group, items]) => (
            <div key={group}>
              <div className="nav-label">{group}</div>
              {items.map((item) => (
                <NavLink key={item.key} to={item.to} className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}>
                  <i className={`bi ${item.icon}`} aria-hidden="true" /> <span>{item.label}</span>
                </NavLink>
              ))}
            </div>
          ))}
        </nav>
        <div className="user-box">
          <Link to="/profile" className="user-link" title="View profile">
            <span className="avatar" aria-hidden="true">{initials(user.full_name || user.username)}</span>
            <div className="user-text"><strong>{user.full_name || user.username}</strong><small>{user.role}</small></div>
          </Link>
          <button type="button" className="icon-btn icon-btn-ghost" onClick={signOut} disabled={busy} title="Sign out" aria-label="Sign out"><i className="bi bi-box-arrow-right" /></button>
        </div>
      </aside>
      {open && <div className="scrim no-print" onClick={() => setOpen(false)} />}

      <div className="main">
        <header className="topbar no-print">
          <button type="button" className="icon-btn menu-btn" onClick={() => setOpen((v) => !v)} aria-label="Open menu" aria-expanded={open}><i className="bi bi-list" /></button>
          <div className="topbar-title"><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>
          <div className="topbar-right">
            <span className="badge badge-role topbar-role">{user.role}</span>
            {actions && <div className="topbar-actions">{actions}</div>}
          </div>
        </header>
        <main className="content" id="content">{children}</main>
      </div>
    </div>
  );
}
