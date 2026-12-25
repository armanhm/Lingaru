import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { draftsLife, dropDraft, dropDrafts, keepDraft, keepOnlyDraftsOf, readDraft } from "./sessionDrafts.js";

beforeEach(() => dropDrafts());

test("a draft is kept by session and item, and gone once dropped or emptied", () => {
  keepDraft(7, "w1", "Mon quartier");
  keepDraft(7, "q3", "le sol");
  assert.equal(readDraft(7, "w1"), "Mon quartier");
  assert.equal(readDraft(8, "w1"), "");
  dropDraft(7, "w1");
  assert.equal(readDraft(7, "w1"), "");
  keepDraft(7, "q3", "");
  assert.equal(readDraft(7, "q3"), "");
  // The practice review shows questions of no session.
  keepDraft(undefined, "q3", "le sol");
  assert.equal(readDraft(undefined, "q3"), "");
});

test("another day's session puts the drafts of the last one away", () => {
  keepDraft(7, "w1", "hier");
  keepDraft(8, "w1", "aujourd'hui");
  keepOnlyDraftsOf(8);
  assert.equal(readDraft(7, "w1"), "");
  assert.equal(readDraft(8, "w1"), "aujourd'hui");
});

test("signing out drops all, and what still arrives after it is not kept", () => {
  const life = draftsLife();
  keepDraft(7, "w1", "Mon quartier");
  dropDrafts();
  assert.equal(readDraft(7, "w1"), "");
  keepDraft(7, "s1", "je parle", life);
  assert.equal(readDraft(7, "s1"), "");
  keepDraft(7, "s1", "je parle", draftsLife());
  assert.equal(readDraft(7, "s1"), "je parle");
});
