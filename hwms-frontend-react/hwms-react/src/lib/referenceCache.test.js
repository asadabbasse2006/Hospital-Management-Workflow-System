import { beforeEach, describe, expect, it, vi } from "vitest";

const fetchAllMock = vi.fn();
const apiMock = vi.fn();

vi.mock("../api/client", () => ({
  fetchAll: (...args) => fetchAllMock(...args),
  api: (...args) => apiMock(...args),
}));

import { clearReferenceCache, getApiReference, getReference, invalidateReference } from "./referenceCache";

beforeEach(() => {
  clearReferenceCache();
  fetchAllMock.mockReset();
  apiMock.mockReset();
});

describe("referenceCache", () => {
  it("fetches on first request and reuses valid cached data", async () => {
    fetchAllMock.mockResolvedValue(["a"]);
    await expect(getReference("/doctors?is_active=true")).resolves.toEqual(["a"]);
    await expect(getReference("/doctors?is_active=true")).resolves.toEqual(["a"]);
    expect(fetchAllMock).toHaveBeenCalledTimes(1);
  });

  it("dedupes concurrent requests for the same key", async () => {
    let resolve;
    fetchAllMock.mockImplementation(() => new Promise((r) => { resolve = r; }));
    const p1 = getReference("/departments");
    const p2 = getReference("/departments");
    resolve(["d"]);
    await expect(p1).resolves.toEqual(["d"]);
    await expect(p2).resolves.toEqual(["d"]);
    expect(fetchAllMock).toHaveBeenCalledTimes(1);
  });

  it("refetches after TTL expiry", async () => {
    vi.useFakeTimers();
    try {
      fetchAllMock.mockResolvedValue(["x"]);
      await getReference("/departments", { ttl: 1000 });
      vi.advanceTimersByTime(1001);
      await getReference("/departments", { ttl: 1000 });
      expect(fetchAllMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it("explicit invalidation forces a fresh fetch", async () => {
    fetchAllMock.mockResolvedValueOnce(["old"]).mockResolvedValue(["new"]);
    await getReference("/departments");
    invalidateReference("/departments");
    await expect(getReference("/departments")).resolves.toEqual(["new"]);
    expect(fetchAllMock).toHaveBeenCalledTimes(2);
  });

  it("failed requests are not cached and can be retried", async () => {
    fetchAllMock.mockRejectedValueOnce(new Error("net")).mockResolvedValue(["ok"]);
    await expect(getReference("/departments")).rejects.toThrow("net");
    await expect(getReference("/departments")).resolves.toEqual(["ok"]);
    expect(fetchAllMock).toHaveBeenCalledTimes(2);
  });

  it("clearReferenceCache drops all entries (logout/session isolation)", async () => {
    fetchAllMock.mockResolvedValue(["data"]);
    await getReference("/doctors?is_active=true");
    clearReferenceCache();
    await getReference("/doctors?is_active=true");
    expect(fetchAllMock).toHaveBeenCalledTimes(2);
  });

  it("getApiReference caches single-response endpoints separately", async () => {
    apiMock.mockResolvedValue({ tests: [] });
    await getApiReference("/laboratory/tests?include_inactive=true");
    await getApiReference("/laboratory/tests?include_inactive=true");
    expect(apiMock).toHaveBeenCalledTimes(1);
    expect(fetchAllMock).not.toHaveBeenCalled();
  });
});
