import { test } from "node:test";
import assert from "node:assert/strict";
import { createFlashcardOutbox } from "./flashcardOutbox.js";

const NOON = Date.parse("2026-12-24T12:00:00Z");
const NO_NETWORK = new Error("Network Error");
const refused = (status) => Object.assign(new Error("refused"), { response: { status, data: {} } });

function memoryStorage() {
  const kept = new Map();
  return {
    getItem: (key) => (kept.has(key) ? kept.get(key) : null),
    setItem: (key, value) => kept.set(key, String(value)),
    removeItem: (key) => kept.delete(key),
  };
}

// An outbox with a server that answers as told: `fail` holds what the next
// calls throw (null: the call works), in order.
function setup({ storage = memoryStorage(), online = true, id = "7" } = {}) {
  const calls = [];
  const world = { now: NOON, online, fail: [], refs: 0, hold: null, tries: 0, owner: true };
  const call = (name) => async (body) => {
    world.tries += 1;
    if (!world.online) throw NO_NETWORK;
    calls.push([name, body]);
    if (world.hold) await world.hold;
    const error = world.fail.shift();
    if (error) throw error;
  };
  const make = () =>
    createFlashcardOutbox({
      id,
      storage,
      review: call("review"),
      undo: call("undo"),
      now: () => world.now,
      isOwner: () => world.owner,
      newRef: () => `r${++world.refs}`,
      setTimer: () => 0,
      clearTimer: () => {},
    });
  return { outbox: make(), make, calls, world, storage };
}

test("an answer goes out at once, without its time, and is then forgotten", async () => {
  const { outbox, calls } = setup();
  assert.equal(outbox.add({ cardId: 11, rating: "good" }), "r1");
  await outbox.flush();
  assert.deepEqual(calls, [["review", { cardId: 11, rating: "good", ref: "r1", answeredAt: undefined }]]);
  assert.equal(outbox.getSnapshot().waiting, 0);
  await outbox.flush();
  assert.equal(calls.length, 1);
});

test("offline answers are kept and sent once, oldest first, with their time", async () => {
  const { outbox, calls, world } = setup({ online: false });
  outbox.add({ cardId: 11, rating: "again" });
  world.now += 60_000;
  outbox.add({ cardId: 12, rating: "good" });
  await outbox.flush();
  assert.deepEqual(calls, []);
  // Tried all the same: a browser without Wi-Fi may still reach a server at home.
  assert.ok(world.tries > 0);
  assert.equal(outbox.getSnapshot().waiting, 2);
  assert.deepEqual([...outbox.waitingCards()], [11, 12]);

  world.online = true;
  world.now += 3_600_000;
  await Promise.all([outbox.flush(), outbox.flush()]);
  assert.deepEqual(calls.map(([, body]) => body), [
    { cardId: 11, rating: "again", ref: "r1", answeredAt: "2026-12-24T12:00:00.000Z" },
    { cardId: 12, rating: "good", ref: "r2", answeredAt: "2026-12-24T12:01:00.000Z" },
  ]);
  assert.equal(outbox.getSnapshot().waiting, 0);
});

test("a page opened again sends what the last one kept", async () => {
  const { outbox, make, calls, world } = setup({ online: false });
  outbox.add({ cardId: 11, rating: "hard" });
  await outbox.flush();
  outbox.stop();
  world.online = true;
  world.now += 86_400_000;
  const next = make();
  assert.equal(next.getSnapshot().waiting, 1);
  await next.flush();
  assert.equal(calls[0][1].answeredAt, "2026-12-24T12:00:00.000Z");
  assert.equal(next.getSnapshot().waiting, 0);
});

test("a send without a reply is sent again under the same name, now with its time", async () => {
  const { outbox, calls, world } = setup();
  world.fail = [NO_NETWORK];
  outbox.add({ cardId: 11, rating: "good" });
  await outbox.flush();
  assert.equal(outbox.getSnapshot().waiting, 1);
  await outbox.flush();
  assert.deepEqual(calls.map(([, b]) => [b.ref, b.answeredAt]), [["r1", undefined], ["r1", "2026-12-24T12:00:00.000Z"]]);
});

test("undo of an answer never sent drops it and sends nothing", async () => {
  const { outbox, calls, world } = setup({ online: false });
  outbox.add({ cardId: 11, rating: "good" });
  await outbox.flush();
  // The first one was tried; this one still waits behind it.
  world.fail = [];
  const ref = outbox.add({ cardId: 12, rating: "again" });
  await outbox.flush();
  outbox.undo({ cardId: 12, ref });
  assert.equal(outbox.getSnapshot().waiting, 1);
  world.online = true;
  await outbox.flush();
  assert.deepEqual(calls.map(([name, b]) => [name, b.ref]), [["review", "r1"]]);
});

test("undo of a saved answer goes to the server", async () => {
  const { outbox, calls } = setup();
  const ref = outbox.add({ cardId: 11, rating: "again" });
  await outbox.flush();
  outbox.undo({ cardId: 11, ref });
  await outbox.flush();
  assert.deepEqual(calls[1], ["undo", { cardId: 11, ref, undoneAt: undefined }]);
});

test("an answer without a reply counts as sent: its undo goes out, never the answer again", async () => {
  const { outbox, calls, world } = setup();
  world.fail = [NO_NETWORK, refused(404)];
  const ref = outbox.add({ cardId: 11, rating: "again" });
  await outbox.flush();
  outbox.undo({ cardId: 11, ref });
  outbox.add({ cardId: 11, rating: "good" });
  await outbox.flush();
  // 404: the server never had it. Then the new answer.
  assert.deepEqual(calls.map(([name, b]) => [name, b.ref]), [["review", "r1"], ["undo", "r1"], ["review", "r2"]]);
  assert.equal(outbox.getSnapshot().refused, 0);
});

test("undo while the answer is on its way waits for it", async () => {
  const { outbox, calls, world } = setup();
  let release;
  world.hold = new Promise((resolve) => { release = resolve; });
  const ref = outbox.add({ cardId: 11, rating: "again" });
  await Promise.resolve();
  outbox.undo({ cardId: 11, ref });
  assert.deepEqual(calls.map(([name]) => name), ["review"]);
  world.hold = null;
  release();
  await outbox.flush();
  assert.deepEqual(calls.map(([name]) => name), ["review", "undo"]);
});

test("an undo without a connection is kept, before the new answer", async () => {
  const { outbox, calls, world } = setup();
  const ref = outbox.add({ cardId: 11, rating: "again" });
  await outbox.flush();
  world.online = false;
  outbox.undo({ cardId: 11, ref });
  outbox.add({ cardId: 11, rating: "good" });
  await outbox.flush();
  assert.equal(outbox.getSnapshot().waiting, 1);
  world.online = true;
  await outbox.flush();
  assert.deepEqual(calls.map(([name, b]) => [name, b.ref]), [["review", "r1"], ["undo", "r1"], ["review", "r2"]]);
});

test("an answer the server refuses is dropped and counted; an undo it refuses is over", async () => {
  const { outbox, world } = setup();
  world.fail = [refused(404), null, refused(409)];
  outbox.add({ cardId: 11, rating: "good" });
  const ref = outbox.add({ cardId: 12, rating: "good" });
  await outbox.flush();
  assert.deepEqual(outbox.getSnapshot(), { waiting: 0, refused: 1, undoRefused: 0 });
  outbox.undo({ cardId: 12, ref });
  await outbox.flush();
  assert.deepEqual(outbox.getSnapshot(), { waiting: 0, refused: 1, undoRefused: 1 });
  // Said once: the page clears it.
  outbox.clearRefused();
  assert.deepEqual(outbox.getSnapshot(), { waiting: 0, refused: 0, undoRefused: 0 });
});

test("undo of an answer the server refused takes the refusal along, and sends nothing", async () => {
  const { outbox, calls, world } = setup();
  world.fail = [refused(404)];
  const ref = outbox.add({ cardId: 11, rating: "good" });
  await outbox.flush();
  assert.equal(outbox.getSnapshot().refused, 1);
  outbox.undo({ cardId: 11, ref });
  await outbox.flush();
  assert.equal(outbox.getSnapshot().refused, 0);
  assert.equal(calls.length, 1);
});

test("an answer refused while its undo was on the way is not a loss", async () => {
  const { outbox, world } = setup();
  world.fail = [refused(404), refused(404)];
  let release;
  world.hold = new Promise((resolve) => { release = resolve; });
  const ref = outbox.add({ cardId: 11, rating: "good" });
  await new Promise((resolve) => { setImmediate(resolve); });
  outbox.undo({ cardId: 11, ref });
  release();
  await outbox.flush();
  assert.deepEqual(outbox.getSnapshot(), { waiting: 0, refused: 0, undoRefused: 0 });
});

test("an undo that had to wait says when it was made", async () => {
  const { outbox, calls, world } = setup();
  const ref = outbox.add({ cardId: 11, rating: "again" });
  await outbox.flush();
  world.online = false;
  world.now += 60_000;
  outbox.undo({ cardId: 11, ref });
  await outbox.flush();
  world.online = true;
  world.now += 86_400_000;
  await outbox.flush();
  assert.deepEqual(calls[1], ["undo", { cardId: 11, ref, undoneAt: "2026-12-24T12:01:00.000Z" }]);
});

test("sends nothing while someone else is signed in, and keeps it all", async () => {
  const { outbox, calls, world } = setup();
  world.owner = false;
  outbox.add({ cardId: 11, rating: "good" });
  outbox.add({ cardId: 12, rating: "good" });
  await outbox.flush();
  assert.equal(world.tries, 0);
  assert.equal(outbox.getSnapshot().waiting, 2);
  // Signed out of this browser halfway through.
  world.owner = true;
  let release;
  world.hold = new Promise((resolve) => { release = resolve; });
  const sending = outbox.flush();
  await new Promise((resolve) => { setImmediate(resolve); });
  world.owner = false;
  release();
  await sending;
  assert.deepEqual(calls.map(([, b]) => b.ref), ["r1"]);
  assert.equal(outbox.getSnapshot().waiting, 1);
});

test("two tabs stuck: what one sends, the other no longer says it waits", async () => {
  const { outbox, make, calls, world } = setup({ online: false });
  const other = make();
  outbox.add({ cardId: 11, rating: "good" });
  await outbox.flush();
  await other.flush();
  assert.equal(other.getSnapshot().waiting, 1);
  let heard = 0;
  other.subscribe(() => { heard += 1; });
  world.online = true;
  await outbox.flush();
  await other.flush();
  assert.equal(other.getSnapshot().waiting, 0);
  assert.equal(heard, 1);
  assert.equal(calls.length, 1);
});

test("a server error keeps that card's answers and lets the others through", async () => {
  const { outbox, calls, world } = setup();
  world.fail = [refused(500)];
  outbox.add({ cardId: 11, rating: "again" });
  outbox.add({ cardId: 11, rating: "good" });
  outbox.add({ cardId: 12, rating: "good" });
  await outbox.flush();
  assert.deepEqual(calls.map(([, b]) => b.ref), ["r1", "r3"]);
  assert.equal(outbox.getSnapshot().waiting, 2);
});

test("a session that ended keeps the answers", async () => {
  const { outbox, calls, world } = setup();
  world.fail = [refused(401)];
  outbox.add({ cardId: 11, rating: "good" });
  outbox.add({ cardId: 12, rating: "good" });
  await outbox.flush();
  assert.equal(calls.length, 1);
  assert.equal(outbox.getSnapshot().waiting, 2);
});

test("stopped, it sends nothing more; each learner has their own", async () => {
  const { outbox, calls, storage, world } = setup({ online: false });
  outbox.add({ cardId: 11, rating: "good" });
  await outbox.flush();
  outbox.stop();
  world.online = true;
  await outbox.flush();
  assert.deepEqual(calls, []);
  const other = setup({ storage, id: "8" });
  await other.outbox.flush();
  assert.deepEqual(other.calls, []);
  outbox.start();
  await outbox.flush();
  assert.equal(calls.length, 1);
});

test("works without storage, and past a broken value in it", async () => {
  const closed = { getItem() { throw new Error("closed"); }, setItem() { throw new Error("closed"); } };
  const a = setup({ storage: closed });
  a.world.fail = [NO_NETWORK];
  a.outbox.add({ cardId: 11, rating: "good" });
  await a.outbox.flush();
  assert.equal(a.outbox.getSnapshot().waiting, 1);
  await a.outbox.flush();
  assert.equal(a.outbox.getSnapshot().waiting, 0);

  const storage = memoryStorage();
  storage.setItem("lingaru:flashcard-answers:7", '[1, null, {"ref": "x"}]');
  const b = setup({ storage });
  await b.outbox.flush();
  assert.deepEqual(b.calls, []);
});

test("nothing but ids, the rating and times is kept on the device", async () => {
  const { outbox, storage } = setup({ online: false });
  outbox.add({ cardId: 11, rating: "good", french: "la gare" });
  const kept = JSON.parse(storage.getItem("lingaru:flashcard-answers:7"));
  assert.deepEqual(Object.keys(kept[0]).sort(), ["at", "cardId", "rating", "ref"]);
});

test("tells its listeners when the number changes, with one stable snapshot between", async () => {
  const { outbox } = setup({ online: false });
  let heard = 0;
  const leave = outbox.subscribe(() => { heard += 1; });
  outbox.add({ cardId: 11, rating: "good" });
  await outbox.flush();
  assert.ok(heard > 0);
  assert.equal(outbox.getSnapshot(), outbox.getSnapshot());
  leave();
});
