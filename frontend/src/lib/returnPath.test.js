import test from "node:test";
import assert from "node:assert/strict";
import { returnPath } from "./returnPath.js";

test("keeps a same-app path with its query and hash", () => {
  assert.equal(returnPath({ pathname: "/exam/12", search: "?part=2", hash: "#q3" }), "/exam/12?part=2#q3");
  assert.equal(returnPath({ pathname: "/practice" }), "/practice");
  assert.equal(returnPath("/read/news"), "/read/news");
});

test("falls back to home when nothing was asked for", () => {
  for (const from of [undefined, null, "", {}, { pathname: "" }, 42, []]) {
    assert.equal(returnPath(from), "/", String(from));
  }
});

test("falls back to home for anything that is not a plain same-app path", () => {
  const rejected = [
    "https://example.com/",
    "javascript:alert(1)",
    "practice",
    "//example.com",
    "/\\example.com",
    "\\\\example.com",
    "/practice\\x",
    "/practice\nnext",
    " /practice",
    { pathname: "//example.com" },
    { pathname: "/practice", search: "?a=1\r\n" },
  ];
  for (const from of rejected) {
    assert.equal(returnPath(from), "/", JSON.stringify(from));
  }
});

test("never returns to the sign-in or sign-up pages", () => {
  for (const from of ["/login", "/login?x=1", "/Login", "/register", "/register/"]) {
    assert.equal(returnPath(from), "/", from);
  }
});
