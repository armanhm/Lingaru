import test from "node:test";
import assert from "node:assert/strict";
import { isSheetRoute } from "./sheetRoutes.js";

test("/progress is a sheet page, with or without a trailing slash", () => {
  assert.equal(isSheetRoute("/progress"), true);
  assert.equal(isSheetRoute("/progress/"), true);
});

test("the path is compared without case, as the router matches it", () => {
  assert.equal(isSheetRoute("/Progress"), true);
});

test("the mistake journal and the home page are not sheet pages", () => {
  assert.equal(isSheetRoute("/progress/mistakes"), false);
  assert.equal(isSheetRoute("/"), false);
});
