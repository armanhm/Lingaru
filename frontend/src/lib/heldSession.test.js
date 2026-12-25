import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { dropHeldSession, heldSession, holdSession } from "./heldSession.js";

const realStorage = globalThis.sessionStorage;
let values;

beforeEach(() => {
  values = new Map();
  globalThis.sessionStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
});
afterEach(() => {
  globalThis.sessionStorage = realStorage;
});

test("a session is held by its kind and id until it is dropped", () => {
  const drill = { session_id: 9, items: [{ id: 1 }] };
  holdSession("grammar", drill);
  assert.deepEqual(heldSession("grammar", "9"), drill);
  assert.equal(heldSession("exam", "9"), null);
  dropHeldSession("grammar", "9");
  assert.equal(heldSession("grammar", "9"), null);
});

test("one without a question, or that cannot be read, is not held", () => {
  holdSession("exam", { session_id: 4, exercises: [] });
  assert.equal(heldSession("exam", 4), null);
  values.set("exam_session_5", "{");
  assert.equal(heldSession("exam", 5), null);
});

test("storage that fails is no error", () => {
  globalThis.sessionStorage = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("full"); },
    removeItem() { throw new Error("blocked"); },
  };
  holdSession("exam", { session_id: 4, exercises: [{}] });
  dropHeldSession("exam", 4);
  assert.equal(heldSession("exam", 4), null);
});
