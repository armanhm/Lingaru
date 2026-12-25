import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_MENU_POSITION,
  MENU_BESIDE_QUERY,
  MENU_POSITIONS,
  MENU_WIDE_QUERY,
  applyMenuAttribute,
  applySideAttribute,
  cleanMenuPosition,
  clearMenuAttribute,
  effectiveMenuPosition,
} from "./menuPosition.js";

test("three places, bottom first and the default", () => {
  assert.deepEqual(MENU_POSITIONS, ["bottom", "top", "left"]);
  assert.equal(DEFAULT_MENU_POSITION, "bottom");
});

test("the choice counts from Tailwind's lg breakpoint", () => {
  assert.equal(MENU_WIDE_QUERY, "(min-width: 64rem)");
});

test("an unknown or missing value is the bottom", () => {
  for (const value of [undefined, null, "", "right", "TOP", 3, ["top"]]) {
    assert.equal(cleanMenuPosition(value), "bottom", String(value));
  }
  for (const value of MENU_POSITIONS) assert.equal(cleanMenuPosition(value), value);
});

test("below the breakpoint the menu is at the bottom whatever is saved", () => {
  assert.equal(effectiveMenuPosition("left", false), "bottom");
  assert.equal(effectiveMenuPosition("top", false), "bottom");
  assert.equal(effectiveMenuPosition("left", true), "left");
  assert.equal(effectiveMenuPosition("top", true), "top");
  assert.equal(effectiveMenuPosition("nowhere", true), "bottom");
});

test("the root carries data-menu only away from the bottom", () => {
  const attrs = new Map();
  const root = {
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: (k) => attrs.delete(k),
  };
  applyMenuAttribute(root, "left");
  assert.equal(attrs.get("data-menu"), "left");
  applyMenuAttribute(root, "top");
  assert.equal(attrs.get("data-menu"), "top");
  applyMenuAttribute(root, "bottom");
  assert.equal(attrs.has("data-menu"), false);
});

test("the open side menu stands beside the page from Tailwind's xl breakpoint", () => {
  assert.equal(MENU_BESIDE_QUERY, "(min-width: 80rem)");
});

test("the root carries data-menu-side only while the open menu takes room beside the page", () => {
  const attrs = new Map();
  const root = {
    setAttribute: (k, v) => attrs.set(k, v),
    removeAttribute: (k) => attrs.delete(k),
  };
  applySideAttribute(root, true);
  assert.equal(attrs.get("data-menu-side"), "open");
  applySideAttribute(root, false);
  assert.equal(attrs.has("data-menu-side"), false);
});

test("clearing outside a browser does nothing", () => {
  assert.doesNotThrow(() => clearMenuAttribute());
});
