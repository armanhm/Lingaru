import { test, expect } from "../support/smokeTest.js";
import { LEARNER } from "../support/mockApi.js";

/*
 * What a signed-in learner does most, end to end in a real browser, with a
 * made-up API: each flow finds its way by the names on the screen. A flow
 * belongs here when its failure would mean the app is broken for everyone;
 * the details of a page are for its component tests.
 */

const place = (page, name) => page.getByRole("navigation").getByRole("link", { name, exact: true });
const title = (page, name) => page.getByRole("heading", { level: 1, name });

async function signIn(page) {
  await page.getByLabel("Username").fill(LEARNER.username);
  await page.getByLabel("Password").fill(LEARNER.password);
  await page.getByRole("button", { name: "Open my notebook" }).click();
}

test.describe("signed out", () => {
  test.use({ signedIn: false });

  test("signing in leads to Today", async ({ page, api }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
    await signIn(page);

    await expect(title(page, "Good afternoon, Camille")).toBeVisible();
    await expect(page.getByRole("link", { name: /^Start, about \d+ min/ })).toBeVisible();
    await expect(place(page, "Today")).toHaveAttribute("aria-current", "page");
    // The token from the sign-in was good: a refresh would hide one that is lost.
    expect(api.count("POST /users/token/refresh/")).toBe(0);
  });
});

test("a chat message gets its reply and its correction, and all are there after a reload", async ({ page }) => {
  await page.goto("/ask");
  await page.getByRole("main").getByRole("link", { name: /^Assistant/ }).click();
  await page.getByLabel("Your message").fill("Je achète des pommes.");
  await page.getByRole("button", { name: "Send", exact: true }).click();

  const thread = page.getByRole("main");
  const reply = thread.getByText("Tu as écrit : « Je achète des pommes. » Très bien !");
  const correction = thread.getByText("J'achète", { exact: true });
  await expect(reply).toBeVisible();
  await expect(page.getByLabel("Your message")).toHaveValue("");
  // The page asks for the correction a little later.
  await expect(correction).toBeVisible();

  await page.reload();
  await expect(reply).toBeVisible();
  await expect(correction).toBeVisible();
});

test("a note saves itself and is there when it is opened again", async ({ page }) => {
  await page.goto("/my-notes");
  await page.getByRole("link", { name: "New note" }).first().click();
  const text = page.getByLabel("The note, in Markdown");
  await text.fill("Le subjonctif après « il faut que ».");
  // Nothing else is touched: only the pause after typing can save it.
  await expect(page.getByText(/^Saved/)).toBeVisible();

  await page.reload();
  await expect(text).toHaveValue("Le subjonctif après « il faut que ».");

  await page.getByLabel("Title").fill("Il faut que");
  await page.getByRole("button", { name: "Back to notes" }).click();
  await page.getByRole("list", { name: "Notes" }).getByRole("link", { name: /Il faut que/ }).click();
  await expect(page.getByLabel("Title")).toHaveValue("Il faut que");
  await expect(text).toHaveValue("Le subjonctif après « il faut que ».");
});

test("a mini game is played to its result, and the badge it earns is told once", async ({ page, api }) => {
  await page.goto("/practice");
  await page.getByRole("main").getByRole("link", { name: /^Mini Games/ }).click();
  await page.getByRole("link", { name: /^Missing Letter/ }).click();

  // Types the letters the game left out, found by "Letter 2 of 6".
  const complete = async (english, french) => {
    await expect(page.getByRole("heading", { name: english })).toBeVisible();
    const blanks = page.getByRole("textbox", { name: /^Letter \d+ of \d+$/ });
    const names = await blanks.evaluateAll((fields) => fields.map((field) => field.getAttribute("aria-label")));
    for (const name of names) {
      const at = Number(name.split(" ")[1]) - 1;
      await page.getByRole("textbox", { name, exact: true }).fill(french[at]);
    }
    await expect(page.getByText("Right", { exact: true })).toBeVisible();
  };
  await complete("house", "maison");
  await page.getByRole("button", { name: "Next word" }).click();
  await complete("book", "livre");
  await page.getByRole("button", { name: "Next word" }).click();
  await expect(page.getByRole("heading", { name: "garden" })).toBeVisible();
  await page.getByRole("button", { name: "Skip" }).click();
  await page.getByRole("button", { name: "See results" }).click();

  await expect(page.getByRole("heading", { name: "Session done" })).toBeVisible();
  await expect(page.getByText("2 of 3 right")).toBeVisible();
  await expect(page.getByText("+4 XP earned")).toBeVisible();
  const badge = page.getByRole("link", { name: /^XP collector New badge earned/ });
  await expect(badge).toBeVisible();

  await page.getByRole("link", { name: "Back to Mini Games" }).click();
  await expect(title(page, "Mini Games")).toBeVisible();

  await expect.poll(() => api.count("POST /gamification/badges/announced/")).toBe(1);
  await page.reload();
  await expect(title(page, "Mini Games")).toBeVisible();
  await expect.poll(() => api.count("GET /gamification/badges/new/")).toBe(3);
  await expect(badge).toHaveCount(0);
});

test("an exercise is opened from Practice, answered and left", async ({ page }) => {
  await page.goto("/today");
  await place(page, "Practice").click();
  await page.getByRole("main").getByRole("link", { name: /^Conjugation/ }).click();
  await page.getByRole("button", { name: "Start drill" }).click();
  // In an exercise the menu steps aside.
  await expect(place(page, "Practice")).toHaveCount(0);

  const field = page.getByLabel("Your conjugation");
  await field.fill("parle");
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByText("Right", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Next" }).click();

  await field.fill("parle");
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByText("Not quite", { exact: true })).toBeVisible();
  await expect(page.getByText("parles", { exact: true })).toBeVisible();
  await expect(page.getByRole("progressbar", { name: "2 of 6" })).toBeVisible();

  await page.getByRole("link", { name: "Leave" }).click();
  await expect(title(page, "Practice")).toBeVisible();
  await expect(place(page, "Practice")).toHaveAttribute("aria-current", "page");
});

test("an expired token is renewed unseen, an ended session asks to sign in and leads back", async ({ page, api }) => {
  await page.goto("/practice");
  await expect(title(page, "Practice")).toBeVisible();

  // Today asks for several things at once; one refresh serves them all.
  api.expireAccess();
  await place(page, "Today").click();
  await expect(title(page, "Good afternoon, Camille")).toBeVisible();
  await expect(page.getByRole("link", { name: /^Start, about \d+ min/ })).toBeVisible();
  expect(api.count("POST /users/token/refresh/")).toBe(1);

  api.endSession();
  await page.goto("/my-notes");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await signIn(page);
  await expect(title(page, "My Notes")).toBeVisible();
});

test("with very large text on a small phone, the page does not move sideways", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto("/today");
  await expect(place(page, "Today")).toBeVisible();
  await page.addStyleTag({ content: "html { font-size: 32px !important; }" });
  const width = () => page.evaluate(() => [document.documentElement.scrollWidth, window.innerWidth]);
  await expect.poll(width).toEqual([320, 320]);
});
