import { API_BASE_URL } from "../config";

// Session-cookie auth: credentials are always included and the CSRF token is
// kept in memory only (never in localStorage/sessionStorage).
let csrfToken = null;
let csrfPending = null;
let unauthorizedHandler = () => {};

export class ApiError extends Error {
  constructor(message, status, redirecting = false) {
    super(message);
    this.status = status;
    this.redirecting = redirecting;
  }
}

export const setUnauthorizedHandler = (fn) => { unauthorizedHandler = fn; };
export const setCsrfToken = (token) => { csrfToken = token || null; };
export const clearCsrfToken = () => { csrfToken = null; };

export function buildQuery(params = {}) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

function describeError(data, status) {
  if (data && typeof data === "object") {
    if (Array.isArray(data.detail)) {
      return data.detail
        .map((item) => `${item?.loc ? item.loc.slice(1).join(".") || "Field" : "Field"}: ${item?.msg || "invalid"}`)
        .join(" ");
    }
    if (typeof data.detail === "string") return data.detail;
    if (typeof data.message === "string") return data.message;
  }
  return `Request failed (${status}).`;
}

async function loadCsrf() {
  if (csrfToken) return csrfToken;
  if (!csrfPending) {
    csrfPending = api("/auth/csrf", { skipCsrf: true })
      .then((data) => {
        if (!data?.csrf_token) throw new ApiError("The server did not return a security token.", 500);
        csrfToken = data.csrf_token;
        return csrfToken;
      })
      .finally(() => { csrfPending = null; });
  }
  return csrfPending;
}

export async function api(path, { method = "GET", body, skipCsrf = false, skipAuthRedirect = false } = {}) {
  const verb = method.toUpperCase();
  const headers = { Accept: "application/json" };
  let payload;

  if (body !== undefined && body !== null) {
    payload = typeof body === "string" ? body : JSON.stringify(body);
    headers["Content-Type"] = "application/json";
  }
  if (verb !== "GET" && verb !== "HEAD" && !skipCsrf) {
    headers["X-CSRF-Token"] = await loadCsrf();
  }

  let response;
  try {
    response = await fetch(API_BASE_URL + path, { method: verb, headers, body: payload, credentials: "include" });
  } catch {
    throw new ApiError("Unable to connect to the server. Check that the backend is running.", 0);
  }

  if (response.status === 401 && !skipAuthRedirect) {
    clearCsrfToken();
    unauthorizedHandler();
    throw new ApiError("Your session has expired. Please sign in again.", 401, true);
  }

  let data = null;
  if (response.status !== 204) {
    const type = response.headers.get("content-type") || "";
    data = type.includes("application/json")
      ? await response.json().catch(() => null)
      : await response.text();
  }

  if (!response.ok) {
    if (response.status === 403) clearCsrfToken(); // fetch a fresh token on the next write
    let message = describeError(data, response.status);
    if (response.status === 403 && message.startsWith("Request failed")) {
      message = "Access denied. Your account may not have permission to perform this action.";
    }
    throw new ApiError(message, response.status);
  }
  return data;
}

// Fetch every page of a list endpoint (the backend caps each request at 100).
export async function fetchAll(path, batch = 100) {
  const items = [];
  let offset = 0;
  const joiner = path.includes("?") ? "&" : "?";
  for (;;) {
    const page = await api(`${path}${joiner}offset=${offset}&limit=${batch}`);
    if (!Array.isArray(page)) throw new ApiError("Unexpected response from the server.", 500);
    items.push(...page);
    if (page.length < batch) break;
    offset += batch;
  }
  return items;
}
