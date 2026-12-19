import test from "node:test";
import assert from "node:assert/strict";
import { resolveMediaUrl } from "./media.js";

test("a relative path on a relative api base stays relative", () => {
  assert.equal(resolveMediaUrl("/media/a.mp3", "/api"), "/media/a.mp3");
});

test("a relative path on an absolute api base gets the host", () => {
  assert.equal(resolveMediaUrl("/media/a.mp3", "https://x.test/api"), "https://x.test/media/a.mp3");
});

test("an absolute url is unchanged", () => {
  assert.equal(resolveMediaUrl("https://cdn.test/a.mp3", "/api"), "https://cdn.test/a.mp3");
});

test("empty is null", () => {
  assert.equal(resolveMediaUrl("", "/api"), null);
  assert.equal(resolveMediaUrl(null, "/api"), null);
});
