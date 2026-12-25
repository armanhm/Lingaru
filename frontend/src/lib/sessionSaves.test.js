import test from "node:test";
import assert from "node:assert/strict";
import { savesEnded, trackSave } from "./sessionSaves.js";

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

test("nothing on its way: nothing to wait for", () => {
  assert.equal(savesEnded(), null);
});

test("gives the save back, and ends once every save has, failed ones too", async () => {
  const first = deferred();
  const second = deferred();
  assert.equal(trackSave(first.promise), first.promise);
  trackSave(second.promise);
  let ended = false;
  const wait = savesEnded().then(() => {
    ended = true;
  });
  first.resolve();
  await first.promise;
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(ended, false);
  second.reject(new Error("down"));
  await wait;
  assert.equal(ended, true);
  assert.equal(savesEnded(), null);
});
