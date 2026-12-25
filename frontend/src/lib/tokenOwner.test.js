import { test } from "node:test";
import assert from "node:assert/strict";
import { tokenOwner } from "./tokenOwner.js";

const token = (claims) => ["e30", Buffer.from(JSON.stringify(claims)).toString("base64url"), "sig"].join(".");

test("reads whose token it is, as text", () => {
  assert.equal(tokenOwner(token({ user_id: 7 })), "7");
  assert.equal(tokenOwner(token({ user_id: "7", name: "\u00e9\u00ff?>" })), "7");
});

test("says null for what is no such token", () => {
  for (const value of [null, undefined, "", "ui-kit", "a.b.c", token({}), token(null)]) {
    assert.equal(tokenOwner(value), null);
  }
});
