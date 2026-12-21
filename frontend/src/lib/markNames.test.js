import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// A mark's name is one line and is never cut. At 390 px wide a mark cell is
// 98 px (three columns in the text column) and the name is 13.5 px semibold
// in the app's sans face. Measured in Chromium (an uncommitted Playwright
// script in sweep-out/progress/, a Range around the name inside a real mark):
// every 13-character name in either locale is at most 90 px ("Month master"
// 89.5, "Perfect score" 86.7), while "Conversationalist" (17) is 112 px and
// "Collection d'XP" (15) is 99 px. So the limit is 13 characters. At 320 px
// the cell is 116 px (two columns).
const LIMIT = 13;

for (const lang of ["en", "fr"]) {
  test(`${lang}: every mark name fits its cell on a 390 px phone (at most ${LIMIT} characters)`, () => {
    const names = JSON.parse(readFileSync(new URL(`../locales/${lang}.json`, import.meta.url), "utf8"))
      .gamification.badges;
    for (const [key, name] of Object.entries(names)) {
      assert.ok(name.length <= LIMIT, `${lang} ${key}: "${name}" has ${name.length} characters`);
    }
  });
}
