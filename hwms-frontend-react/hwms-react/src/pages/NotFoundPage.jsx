import { Link } from "react-router-dom";

export default function NotFoundPage() {
  return (
    <div className="page" style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "60vh" }}>
      <section className="card" style={{ maxWidth: 480, width: "100%", textAlign: "center", padding: 32 }}>
        <div style={{ fontSize: 56, fontWeight: 700, color: "var(--primary, #0d6efd)", lineHeight: 1 }}>404</div>
        <h1 style={{ fontSize: 22, margin: "8px 0" }}>Page Not Found</h1>
        <p className="cell-sub" style={{ marginBottom: 20 }}>
          The page you are looking for does not exist or may have been moved.
        </p>
        <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
          <Link to="/" className="btn btn-primary">
            <i className="bi bi-house" aria-hidden="true" /> Return to Homepage
          </Link>
          <Link to="/dashboard" className="btn btn-light">
            <i className="bi bi-grid-1x2" aria-hidden="true" /> Go to Dashboard
          </Link>
        </div>
      </section>
    </div>
  );
}
