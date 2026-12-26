import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const flat = (part, path = "") =>
  Object.entries(part).flatMap(([key, value]) =>
    typeof value === "object" ? flat(value, `${path}${key}.`) : [[path + key, value]],
  );
const read = (language) =>
  flat(JSON.parse(readFileSync(new URL(`../../src/locales/${language}.json`, import.meta.url), "utf8")));

test("the two locale files have the same keys, each with a text", () => {
  const [en, fr] = [read("en"), read("fr")];
  assert.deepEqual(fr.map(([key]) => key).sort(), en.map(([key]) => key).sort());
  assert.deepEqual([...en, ...fr].filter(([, text]) => typeof text !== "string" || !text.trim()), []);
});
