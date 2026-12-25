import test from "node:test";
import assert from "node:assert/strict";
import { CARD_IDS, resolveCards } from "./dashboardCards.js";

const saved = (today_widgets, mode = "general") => resolveCards({ mode, preferences: { today_widgets } });

test("by default everything but the quick question shows, the path first", () => {
  const { visible, hidden, isCustomized } = resolveCards({});
  assert.deepEqual(visible, ["path", "compass", "days", "word_of_day", "tcf", "flashcards"]);
  assert.deepEqual(hidden, ["quick_ask"]);
  assert.equal(isCustomized, false);
  assert.ok(resolveCards({ mode: "agentic" }).visible.includes("quick_ask"));
  for (const mode of ["general", "exam", "agentic"]) {
    assert.deepEqual([...resolveCards({ mode }).order].sort(), [...CARD_IDS].sort());
  }
});

test("a choice saved before the dashboard: the rhythm is the days, the readiness is the TCF", () => {
  const { visible, hidden } = saved({
    order: ["word_of_day", "daily_goal", "rhythm", "readiness", "quick_ask"],
    hidden: ["rhythm", "quick_ask", "daily_goal"],
  });
  assert.deepEqual(hidden, ["days", "quick_ask"]);
  assert.deepEqual(visible, ["path", "compass", "word_of_day", "tcf", "flashcards"]);
});

test("where an old id and its new one are both saved, the new one wins", () => {
  const both = saved({ order: ["readiness", "path", "tcf", "days"], hidden: ["rhythm"] });
  assert.ok(both.order.indexOf("tcf") > both.order.indexOf("path"));
  assert.ok(both.visible.includes("days"));
  assert.ok(!both.order.includes("readiness") && !both.hidden.includes("rhythm"));
});

test("a saved order is kept, and a card it does not know takes its usual place", () => {
  assert.deepEqual(saved({ order: ["flashcards", "path", "tcf"], hidden: [] }).order, [
    "flashcards", "quick_ask", "path", "compass", "days", "word_of_day", "tcf",
  ]);
});

test("anything unreadable falls back to the defaults", () => {
  assert.deepEqual(saved("nonsense").order, resolveCards({}).order);
  assert.deepEqual(saved({ order: [3, "nope", "days", "days"], hidden: "x" }).hidden, ["quick_ask"]);
});
