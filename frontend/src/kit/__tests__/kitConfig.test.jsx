// @vitest-environment node
import { describe, it, expect } from "vitest";
import { join } from "node:path";
import kitConfig, { fakeApiClient } from "../../../vite.kit.config.mjs";

const src = join(import.meta.dirname, "../..");
const REAL = join(src, "api/client.js");
const FAKE = join(src, "kit/fakeClient.js");

// The plugin asks Vite to resolve the import, then swaps the app's client
// module (by its resolved path) for the fake one; nothing else changes.
function resolveWith(resolved, source, importer) {
  const plugin = fakeApiClient();
  return plugin.resolveId.call({ resolve: async () => (resolved ? { id: resolved } : null) }, source, importer, {});
}

describe("the kit build", () => {
  it("resolves the app's API client to the fake client", async () => {
    expect(await resolveWith(REAL, "./client", join(src, "api/core.js"))).toBe(FAKE);
    expect(await resolveWith(REAL, "../api/client", join(src, "contexts/AuthContext.jsx"))).toBe(FAKE);
  });

  it("leaves every other module alone", async () => {
    expect(await resolveWith(join(src, "lib/client.js"), "./client", join(src, "lib/x.js"))).toBeNull();
    expect(await resolveWith(null, "./client", join(src, "lib/x.js"))).toBeNull();
    // The fake client itself must reach nothing through the swap.
    expect(await resolveWith(REAL, "../api/client", FAKE)).toBeNull();
  });

  it("builds kit.html into dist-kit with relative paths", () => {
    expect(kitConfig.base).toBe("./");
    expect(kitConfig.build.outDir).toBe("dist-kit");
  });

  it("keeps its own dependency cache, apart from the app's", () => {
    // The app's dev server uses Vite's default node_modules/.vite; sharing it
    // let one server's restart leave the other serving outdated deps (a blank page).
    expect(kitConfig.cacheDir).toBe("node_modules/.vite-kit");
  });
});
