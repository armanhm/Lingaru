import test from "node:test";
import assert from "node:assert/strict";
import { MENU_GLASS_KEY, applyGlassAttribute } from "./menuGlass.js";

test("the device's copy has its own key", () => {
  assert.equal(MENU_GLASS_KEY, "menu-glass");
});

test("clear glass is one attribute on the root, gone when frosted", () => {
  const attributes = new Map();
  const root = {
    setAttribute: (name, value) => attributes.set(name, value),
    removeAttribute: (name) => attributes.delete(name),
  };
  applyGlassAttribute(root, true);
  assert.deepEqual([...attributes], [["data-menu-glass", "clear"]]);
  applyGlassAttribute(root, false);
  assert.deepEqual([...attributes], []);
});
