import { defineConfig, devices } from "@playwright/test";

/**
 * Smoke tests of the signed-in app (e2e/smoke/): a few short flows against the
 * built bundle with a made-up API (e2e/support/mockApi.js).
 *
 * Run locally:
 *   npm run build && npm run test:smoke
 *
 * SMOKE_PORT moves the server when another one has the port. No retries: a
 * flow that fails now and then is a fault to repair, in the app or in the flow.
 */
const PORT = Number(process.env.SMOKE_PORT || 5211);

export default defineConfig({
  testDir: "./e2e/smoke",
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  timeout: 20_000,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",

  use: {
    ...devices["Desktop Chrome"],
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1280, height: 800 },
    locale: "en-US",
    timezoneId: "UTC",
    reducedMotion: "reduce",
    trace: "retain-on-failure",
  },

  webServer: {
    command: `node e2e/support/server.mjs --port=${PORT}`,
    url: `http://127.0.0.1:${PORT}`,
    // Never the server of something else that happens to run on the port.
    reuseExistingServer: false,
    timeout: 15_000,
  },
});
