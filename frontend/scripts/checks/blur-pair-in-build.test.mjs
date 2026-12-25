import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = join(import.meta.dirname, "blur-pair-in-build.mjs");

// Runs the check on a folder with one stylesheet (none when css is null).
function check(css) {
  const dir = mkdtempSync(join(tmpdir(), "blur-check-"));
  try {
    if (css !== null) writeFileSync(join(dir, "index-abc.css"), css);
    return spawnSync(process.execPath, [script, dir], { encoding: "utf8" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const BOTH = "-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)";

test("passes when every rule has both properties", () => {
  const run = check(`.a{${BOTH}}@media print{.b{color:red;-webkit-backdrop-filter:none;backdrop-filter:none}}.c{color:red}`);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /2 rules with both/);
});

test("fails when a rule lost the plain property, and names it", () => {
  const run = check(`.a{${BOTH}}.glass{color:red;-webkit-backdrop-filter:blur(6px)}`);
  assert.equal(run.status, 1);
  assert.match(run.stderr, /\.glass has no backdrop-filter/);
  assert.doesNotMatch(run.stderr, /\.a has/);
});

test("fails when a rule lost the prefixed property", () => {
  const run = check(".glass{backdrop-filter:blur(6px)}");
  assert.equal(run.status, 1);
  assert.match(run.stderr, /\.glass has no -webkit-backdrop-filter/);
});

test("reads none values inside @supports, and not the condition itself", () => {
  const condition = "@supports not ((-webkit-backdrop-filter:blur(1px)) or (backdrop-filter:blur(1px)))";
  assert.equal(check(`${condition}{.a{color:red}}`).status, 0);
  assert.equal(check(`${condition}{.a{-webkit-backdrop-filter:none}}`).status, 1);
});

test("counts a nested rule apart from its parent", () => {
  const run = check(".a{-webkit-backdrop-filter:none;&:before{backdrop-filter:none}}");
  assert.equal(run.status, 1);
  assert.match(run.stderr, /2 built rules/);
});

test("is not misled by strings, comments, escapes, transitions or variables", () => {
  const css = `.a\\{b{content:"}{;backdrop-filter:x";/* } backdrop-filter:none; */transition:backdrop-filter .2s;--x:backdrop-filter;${BOTH}}`;
  const run = check(css);
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /1 rules with both/);
});

test("fails when there is no stylesheet to read", () => {
  assert.equal(check(null).status, 1);
});
