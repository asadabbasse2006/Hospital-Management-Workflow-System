import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, clearCsrfToken, setCsrfToken, setUnauthorizedHandler } from "../api/client";
import { clearReferenceCache } from "../lib/referenceCache";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  // unknown: not checked yet | loading | authed | anon
  const [status, setStatus] = useState("unknown");
  const [reason, setReason] = useState(null);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearReferenceCache();
      setUser(null);
      setStatus("anon");
      setReason("expired");
    });
  }, []);

  // Called by protected routes. The login page never calls it, so visiting
  // the login screen does not produce a failing /auth/me request.
  const refresh = useCallback(async () => {
    setStatus("loading");
    try {
      const me = await api("/auth/me", { skipAuthRedirect: true });
      setUser(me);
      setStatus("authed");
    } catch (error) {
      setUser(null);
      setStatus("anon");
      setReason(error.status === 401 ? null : error.message);
    }
  }, []);

  const login = useCallback(async (username, password) => {
    const data = await api("/auth/login", {
      method: "POST",
      body: { username, password },
      skipCsrf: true,
      skipAuthRedirect: true,
    });

    if (data?.requires_2fa) {
      if (!data.challenge_id) {
        throw new Error("The server returned an incomplete 2FA challenge.");
      }
      return { requires2fa: true, challenge: data };
    }

    if (!data?.user) throw new Error("The server returned an unexpected login response.");
    setCsrfToken(data.csrf_token);
    setUser(data.user);
    setStatus("authed");
    setReason(null);
    return data.user;
  }, []);

  const verify2fa = useCallback(async (challengeId, otp, username) => {
    const body = { challenge_id: challengeId, otp };
    if (username) body.username = username;
    const data = await api("/auth/verify-2fa", {
      method: "POST",
      body,
      skipCsrf: true,
      skipAuthRedirect: true,
    });
    if (!data?.user) throw new Error("The server returned an unexpected verification response.");
    setCsrfToken(data.csrf_token);
    setUser(data.user);
    setStatus("authed");
    setReason(null);
    return data.user;
  }, []);

  const resend2fa = useCallback(async (challengeId) => {
    return api("/auth/resend-2fa", {
      method: "POST",
      body: { challenge_id: challengeId },
      skipCsrf: true,
      skipAuthRedirect: true,
    });
  }, []);

  const logout = useCallback(async () => {
    await api("/auth/logout", { method: "POST" }); // throws on failure; caller shows it
    clearCsrfToken();
    clearReferenceCache();
    setUser(null);
    setStatus("anon");
    setReason("logout");
  }, []);

  const clearReason = useCallback(() => {
    setReason(null);
  }, []);

  const value = useMemo(
    () => ({ user, status, reason, refresh, login, verify2fa, resend2fa, logout, clearReason }),
    [user, status, reason, refresh, login, verify2fa, resend2fa, logout, clearReason],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
