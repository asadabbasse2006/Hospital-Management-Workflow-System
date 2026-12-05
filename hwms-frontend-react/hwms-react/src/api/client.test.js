import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const BASE = "http://127.0.0.1:8000/api/v1";

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

async function loadClient() {
  vi.resetModules();
  return import("../api/client");
}

describe("api client", () => {
  let fetchMock;
  let client;

  beforeEach(async () => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    client = await loadClient();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends GET requests with credentials and JSON accept header", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ ok: true }));

    const data = await client.api("/patients/search?query=ali");

    expect(data).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${BASE}/patients/search?query=ali`);
    expect(init.method).toBe("GET");
    expect(init.credentials).toBe("include");
    expect(init.headers.Accept).toBe("application/json");
    expect(init.headers["X-CSRF-Token"]).toBeUndefined();
  });

  it("fetches a CSRF token before the first write and reuses it", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ csrf_token: "tok-1" }))
      .mockResolvedValueOnce(jsonResponse({ created: true }, 201))
      .mockResolvedValueOnce(jsonResponse({ updated: true }));

    await client.api("/departments", { method: "POST", body: { name: "Cardiology" } });
    await client.api("/departments/1", { method: "PATCH", body: { name: "Cardio" } });

    expect(fetchMock).toHaveBeenCalledTimes(3); // csrf + 2 writes
    const [csrfUrl, csrfInit] = fetchMock.mock.calls[0];
    expect(csrfUrl).toBe(`${BASE}/auth/csrf`);
    expect(csrfInit.method).toBe("GET");

    const [, postInit] = fetchMock.mock.calls[1];
    expect(postInit.method).toBe("POST");
    expect(postInit.headers["X-CSRF-Token"]).toBe("tok-1");
    expect(postInit.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(postInit.body)).toEqual({ name: "Cardiology" });

    const [, patchInit] = fetchMock.mock.calls[2];
    expect(patchInit.headers["X-CSRF-Token"]).toBe("tok-1"); // cached, no second csrf fetch
  });

  it("deduplicates concurrent CSRF fetches", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ csrf_token: "tok-x" }))
      .mockResolvedValue(jsonResponse({ ok: true }));

    await Promise.all([
      client.api("/a", { method: "POST", body: {} }),
      client.api("/b", { method: "POST", body: {} }),
    ]);

    const csrfCalls = fetchMock.mock.calls.filter(([url]) => url.endsWith("/auth/csrf"));
    expect(csrfCalls).toHaveLength(1);
  });

  it("returns null for 204 responses", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ csrf_token: "tok" }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(client.api("/items/5", { method: "DELETE" })).resolves.toBeNull();
    const [, init] = fetchMock.mock.calls[1];
    expect(init.headers["X-CSRF-Token"]).toBe("tok");
  });

  it("passes through skipCsrf for login-style calls", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ user: { id: 1 } }));

    await client.api("/auth/login", {
      method: "POST",
      body: { username: "u", password: "p" },
      skipCsrf: true,
      skipAuthRedirect: true,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers["X-CSRF-Token"]).toBeUndefined();
  });

  it("surfaces FastAPI validation detail arrays as readable messages", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        { detail: [{ loc: ["body", "name"], msg: "field required" }] },
        422,
      ),
    );

    const error = await client.api("/x", { method: "POST", body: {} }).catch((e) => e);
    expect(error).toBeInstanceOf(client.ApiError);
    expect(error.status).toBe(422);
    expect(error.message).toContain("name");
    expect(error.message).toContain("field required");
  });

  it("uses the detail string for simple API errors", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ detail: "Not found" }, 404));
    const error = await client.api("/missing").catch((e) => e);
    expect(error.status).toBe(404);
    expect(error.message).toBe("Not found");
  });

  it("falls back to a generic message for non-JSON error bodies", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("<html>oops</html>", { status: 500, headers: { "Content-Type": "text/html" } }),
    );
    const error = await client.api("/x").catch((e) => e);
    expect(error.status).toBe(500);
    expect(error.message).toBe("Request failed (500).");
  });

  it("handles 401 by notifying the unauthorized handler and marking redirect", async () => {
    const onUnauthorized = vi.fn();
    client.setUnauthorizedHandler(onUnauthorized);
    fetchMock.mockResolvedValueOnce(jsonResponse({ detail: "expired" }, 401));

    const error = await client.api("/visits").catch((e) => e);
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(error.status).toBe(401);
    expect(error.redirecting).toBe(true);
    expect(error.message).toMatch(/session has expired/i);
  });

  it("does not trigger the unauthorized handler when skipAuthRedirect is set", async () => {
    const onUnauthorized = vi.fn();
    client.setUnauthorizedHandler(onUnauthorized);
    fetchMock.mockResolvedValueOnce(jsonResponse({ detail: "no session" }, 401));

    const error = await client.api("/auth/me", { skipAuthRedirect: true }).catch((e) => e);
    expect(onUnauthorized).not.toHaveBeenCalled();
    expect(error.status).toBe(401);
    expect(error.redirecting).toBe(false);
    expect(error.message).toBe("no session");
  });

  it("clears the cached CSRF token on 403 so the next write refetches", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ csrf_token: "tok-old" }))
      .mockResolvedValueOnce(jsonResponse({ detail: "Forbidden" }, 403))
      .mockResolvedValueOnce(jsonResponse({ csrf_token: "tok-new" }))
      .mockResolvedValueOnce(jsonResponse({ ok: true }));

    await client.api("/x", { method: "POST", body: {} }).catch(() => {});
    await client.api("/y", { method: "POST", body: {} });

    const csrfCalls = fetchMock.mock.calls.filter(([url]) => url.endsWith("/auth/csrf"));
    expect(csrfCalls).toHaveLength(2);
    const [, lastInit] = fetchMock.mock.calls[3];
    expect(lastInit.headers["X-CSRF-Token"]).toBe("tok-new");
  });

  it("turns network failures into a connection ApiError", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    const error = await client.api("/x").catch((e) => e);
    expect(error).toBeInstanceOf(client.ApiError);
    expect(error.status).toBe(0);
    expect(error.message).toMatch(/unable to connect/i);
  });
});

describe("buildQuery", () => {
  it("serializes params and skips empty values", async () => {
    const { buildQuery } = await loadClient();
    expect(buildQuery({ a: 1, b: "", c: null, d: undefined, e: "x y" })).toBe("?a=1&e=x+y");
    expect(buildQuery({})).toBe("");
  });
});

describe("fetchAll", () => {
  let fetchMock;
  let client;

  beforeEach(async () => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    client = await loadClient();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("paginates until a short page is returned", async () => {
    const page1 = Array.from({ length: 100 }, (_, i) => i);
    const page2 = [100, 101];
    fetchMock
      .mockResolvedValueOnce(jsonResponse(page1))
      .mockResolvedValueOnce(jsonResponse(page2));

    const all = await client.fetchAll("/visits");
    expect(all).toHaveLength(102);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][0]).toContain("offset=0");
    expect(fetchMock.mock.calls[0][0]).toContain("limit=100");
    expect(fetchMock.mock.calls[1][0]).toContain("offset=100");
  });

  it("respects an existing query string when appending pagination", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse([1]));
    await client.fetchAll("/visits?status=Completed");
    expect(fetchMock.mock.calls[0][0]).toContain("status=Completed&offset=0");
  });

  it("rejects non-array responses", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ items: [] }));
    const error = await client.fetchAll("/visits").catch((e) => e);
    expect(error).toBeInstanceOf(client.ApiError);
  });
});
