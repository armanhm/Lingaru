import { test as base, expect } from "@playwright/test";
import { createMockApi } from "./mockApi.js";

export { expect };

// A fixed midday instant (the config's time zone is UTC), as in visual.spec.js.
const NOW = new Date("2026-06-15T12:00:00Z");
// A page that has asked for nothing this long has come to rest.
const QUIET_MS = 500;
const FONTS = new Set(["fonts.googleapis.com", "fonts.gstatic.com"]);

/*
 * The test of the smoke flows. Each test gets its own made-up API (`api`,
 * mockApi.js), answered through page.route, and starts signed in unless it
 * says `test.use({ signedIn: false })`. A test also fails when the app asks
 * the API for something that has no mock, asks another site for anything but
 * the fonts, or throws an error that nothing catches (but for one thrown in a
 * timer: the fixed clock runs the timers itself and keeps their errors).
 */
export const test = base.extend({
  signedIn: [true, { option: true }],

  // eslint-disable-next-line no-empty-pattern -- Playwright reads the fixtures it needs from this pattern
  api: async ({}, provide) => {
    await provide(createMockApi({ now: NOW }));
  },

  // The browser as the learner left it: the day sky and, signed in, the tokens.
  storageState: async ({ api, signedIn, baseURL }, provide) => {
    const { access, refresh } = api.tokens();
    const localStorage = [{ name: "theme", value: "day" }];
    if (signedIn) localStorage.push({ name: "access_token", value: access }, { name: "refresh_token", value: refresh });
    await provide({ cookies: [], origins: [{ origin: baseURL, localStorage }] });
  },

  page: async ({ page, api, baseURL }, provide) => {
    const elsewhere = [];
    const errors = [];
    let lastRequest = Date.now();
    page.on("request", () => {
      lastRequest = Date.now();
    });
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route((url) => url.origin !== baseURL, (route) => {
      const url = new URL(route.request().url());
      if (!FONTS.has(url.hostname)) elsewhere.push(url.origin);
      return route.abort();
    });
    await page.route((url) => url.origin === baseURL && url.pathname.startsWith("/api/"), (route) => {
      const request = route.request();
      const { status, body, headers } = api.answer({
        method: request.method(),
        path: new URL(request.url()).pathname.slice("/api".length),
        body: request.postDataJSON(),
        token: request.headers().authorization?.replace("Bearer ", ""),
      });
      return route.fulfill({ status, json: body, headers });
    });
    await page.clock.setFixedTime(NOW);

    await provide(page);

    // What the last step set off still counts.
    await expect.poll(() => Date.now() - lastRequest, { message: "the page comes to rest" }).toBeGreaterThan(QUIET_MS);
    expect(api.unknown, "calls without a mock in e2e/support/mockApi.js").toEqual([]);
    expect(elsewhere, "requests to other sites").toEqual([]);
    expect(errors, "uncaught errors in the page").toEqual([]);
  },
});
