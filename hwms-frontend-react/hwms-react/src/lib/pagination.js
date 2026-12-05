// Returns the slice of `items` for a 1-based page. Pure helper shared by the
// list pages so page math stays consistent; no fetching or filtering here.
export function paginate(items, page, pageSize) {
  const list = Array.isArray(items) ? items : [];
  const size = Number.isFinite(pageSize) && pageSize > 0 ? pageSize : list.length || 1;
  const current = Number.isFinite(page) && page > 0 ? Math.floor(page) : 1;
  return list.slice((current - 1) * size, current * size);
}
