import { useEffect } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { LoadingBlock } from "./ui";

export default function RequireAuth({ roles, children }) {
  const { user, status, reason, refresh } = useAuth();
  const location = useLocation();

  useEffect(() => { if (status === "unknown") refresh(); }, [status, refresh]);

  if (status === "unknown" || status === "loading") {
    return <div className="boot"><LoadingBlock text="Checking your session..." /></div>;
  }
  if (!user) {
    if (reason === "logout") {
      return <Navigate to="/" replace />;
    }
    return <Navigate to="/login" replace state={{ from: location.pathname, reason: reason || "expired" }} />;
  }
  if (roles && !roles.includes(user.role)) {
    return <Navigate to="/dashboard" replace />;
  }
  return children;
}
