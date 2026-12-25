import { describe, it, expect } from "vitest";

/*
 * Small text stays readable: at least 11 px, and in a grey that has 4.5:1 on
 * the cards. By day surface-300 and surface-400 are too pale for that, by
 * night surface-500 and darker are too dark.
 */
const files = import.meta.glob(["/src/**/*.jsx", "!/src/**/*.test.jsx", "!/src/kit/**"], {
  query: "?raw",
  import: "default",
  eager: true,
});

const found = (pattern) =>
  Object.entries(files).flatMap(([path, text]) => [...text.matchAll(pattern)].map((m) => `${path}: ${m[0].trim()}`));

describe("small text", () => {
  it("has the files to look at", () => {
    expect(Object.keys(files).length).toBeGreaterThan(200);
  });

  it("is never in a grey too pale by day or too dark by night", () => {
    expect(found(/(?<![\w:-])text-surface-(200|300|400)\b/g)).toEqual([]);
    expect(found(/(?<![\w:-])dark:text-surface-[5-9]00\b/g)).toEqual([]);
  });

  it("is at least 11 px", () => {
    expect(found(/text-\[(\d|10)(\.\d+)?px\]/g)).toEqual([]);
  });
});
