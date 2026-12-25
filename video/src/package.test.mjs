import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

test("every Remotion package is pinned to the same exact version", () => {
  const { dependencies } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const versions = Object.entries(dependencies)
    .filter(([name]) => name === "remotion" || name.startsWith("@remotion/"))
    .map(([, version]) => version);
  assert.ok(versions.length >= 2);
  assert.equal(new Set(versions).size, 1, versions.join(", "));
  assert.match(versions[0], /^\d+\.\d+\.\d+$/);
});
