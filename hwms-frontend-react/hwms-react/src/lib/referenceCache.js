import { api, fetchAll } from "../api/client";

// Short-lived in-memory cache for stable reference data only
// (doctors, departments, catalogs). Operational data must NOT use this.
const DEFAULT_TTL_MS = 60_000;
const store = new Map(); // key -> { data, expiresAt }
const inflight = new Map(); // key -> Promise (dedupes concurrent requests)

export function invalidateReference(key) {
  store.delete(key);
}

export function clearReferenceCache() {
  store.clear();
  inflight.clear();
}

function cached(key, ttl, request) {
  const hit = store.get(key);
  if (hit && hit.expiresAt > Date.now()) return Promise.resolve(hit.data);
  const pending = inflight.get(key);
  if (pending) return pending;
  const promise = request()
    .then((data) => {
      store.set(key, { data, expiresAt: Date.now() + ttl });
      return data;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return promise;
}

// For paginated endpoints consumed via fetchAll.
export function getReference(path, { ttl = DEFAULT_TTL_MS } = {}) {
  return cached(path, ttl, () => fetchAll(path));
}

// For single-response endpoints consumed via api().
export function getApiReference(path, { ttl = DEFAULT_TTL_MS } = {}) {
  return cached(path, ttl, () => api(path));
}
