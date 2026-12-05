import { Component } from "react";
import { Link } from "react-router-dom";

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error, info) {
    // Development-safe logging only; never render error details to users.
    if (import.meta.env.DEV) {
      // eslint-disable-next-line no-console
      console.error("ErrorBoundary caught an error:", error, info?.componentStack);
    }
  }

  handleRetry = () => {
    this.setState({ hasError: false });
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    const { title = "Something went wrong", homePath = "/dashboard", homeLabel = "Back to Dashboard" } = this.props;

    return (
      <div className="page" role="alert" style={{ display: "flex", alignItems: "center", justifyContent: "center", minHeight: "60vh" }}>
        <section className="card" style={{ maxWidth: 480, width: "100%", textAlign: "center", padding: 32 }}>
          <i className="bi bi-exclamation-octagon" style={{ fontSize: 40, color: "var(--danger, #dc3545)" }} />
          <h1 style={{ fontSize: 22, margin: "12px 0 8px" }}>{title}</h1>
          <p className="cell-sub" style={{ marginBottom: 20 }}>
            An unexpected error occurred while loading this section. You can try again, or return to the dashboard.
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
            <button type="button" className="btn btn-primary" onClick={this.handleRetry}>
              <i className="bi bi-arrow-clockwise" /> Try Again
            </button>
            <Link to={homePath} className="btn btn-light">
              {homeLabel}
            </Link>
          </div>
        </section>
      </div>
    );
  }
}
