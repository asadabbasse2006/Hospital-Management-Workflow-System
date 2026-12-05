import { describe, expect, it } from "vitest";
import { paginate } from "./pagination";

const items = Array.from({ length: 25 }, (_, i) => i + 1);

describe("paginate", () => {
  it("returns the first page slice", () => {
    expect(paginate(items, 1, 10)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("returns the correct middle and last pages", () => {
    expect(paginate(items, 2, 10)).toEqual([11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
    expect(paginate(items, 3, 10)).toEqual([21, 22, 23, 24, 25]);
  });

  it("returns an empty array for pages beyond the data", () => {
    expect(paginate(items, 4, 10)).toEqual([]);
  });

  it("handles non-array input safely", () => {
    expect(paginate(null, 1, 10)).toEqual([]);
    expect(paginate(undefined, 1, 10)).toEqual([]);
  });

  it("falls back to sane values for invalid page or pageSize", () => {
    expect(paginate(items, 0, 10)).toEqual(paginate(items, 1, 10));
    expect(paginate(items, -3, 10)).toEqual(paginate(items, 1, 10));
    expect(paginate(items, 1, 0)).toEqual(items);
    expect(paginate(items, 1, -5)).toEqual(items);
  });

  it("matches the previous inline slice formula exactly", () => {
    const PAGE_SIZE = 10;
    for (let page = 1; page <= 4; page += 1) {
      expect(paginate(items, page, PAGE_SIZE)).toEqual(
        items.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
      );
    }
  });
});
