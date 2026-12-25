import { test, expect } from "@playwright/test";

/**
 * Visual regression baselines for the unauthenticated surface. These
 * pages don't depend on the backend, so they're deterministic in CI.
 *
 * The sky follows the clock (index.html picks the phase before the bundle
 * runs), so every page here is pinned: the browser clock is fixed at a
 * midday instant and the stored sky choice is "day". A run at any hour then
 * renders the same day sky.
 *
 * Adding auth'd-page snapshots would require either mocking the API or
 * spinning up the backend; deferred for now to keep the suite cheap.
 *
 * Baselines are rendered on Linux inside the Playwright image: regenerate
 * them with the visual-regression workflow's `update_snapshots` input, not
 * on a laptop (fonts and anti-aliasing differ).
 */

// A fixed midday instant (the config's time zone is UTC).
const FIXED_NOW = new Date("2026-06-15T12:00:00Z");

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(FIXED_NOW);
  await page.addInitScript(() => {
    window.localStorage.setItem("theme", "day");
  });
});

const SHOT = { fullPage: true, animations: "disabled" };

// Before the bundle has run, the page is already the colour of the theme: no
// flash of another colour on reload. No picture, so no baseline.
test("the first paint has the colour of the theme", async ({ page }) => {
  await page.route("**/*.js", (route) => route.abort());
  await page.addInitScript(() => window.localStorage.setItem("theme", "garden"));
  await page.goto("/login");
  await expect(page.locator("html")).toHaveAttribute("data-sky-phase", "garden");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(169, 194, 179)");
});

test.describe("Public surface", () => {
  test("login page", async ({ page }) => {
    await page.goto("/login");
    await page.waitForLoadState("networkidle");
    await expect(page.locator("html")).toHaveAttribute("data-sky-phase", "day");
    await expect(page).toHaveScreenshot("login.png", SHOT);
  });

  test("register page", async ({ page }) => {
    await page.goto("/register");
    await page.waitForLoadState("networkidle");
    await expect(page.locator("html")).toHaveAttribute("data-sky-phase", "day");
    await expect(page).toHaveScreenshot("register.png", SHOT);
  });
});
