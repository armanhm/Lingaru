import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const script = join(import.meta.dirname, "lighthouse-pages.mjs");
const SITE = "http://localhost:5211";

// Runs the check on a folder with one report (none when report is null).
function check(report) {
  const dir = mkdtempSync(join(tmpdir(), "lighthouse-check-"));
  try {
    if (report) writeFileSync(join(dir, "lhr-1.json"), JSON.stringify(report));
    return spawnSync(process.execPath, [script, dir], { encoding: "utf8" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const report = ({ finalDisplayedUrl = `${SITE}/today`, requests = [], errors = [] } = {}) => ({
  requestedUrl: `${SITE}/today`,
  finalDisplayedUrl,
  audits: {
    "network-requests": { details: { items: [{ url: `${SITE}/today`, statusCode: 200 }, ...requests] } },
    "errors-in-console": { details: { items: errors } },
  },
});

test("passes for a page that loaded, also without the fonts", () => {
  const fonts = "https://fonts.googleapis.com/css2";
  const run = check(report({ requests: [{ url: fonts, statusCode: -1 }], errors: [{ source: "network", description: "Failed to load" }] }));
  assert.equal(run.status, 0, run.stderr);
});

test("fails for each way a page can miss itself, and says which", () => {
  const cases = [
    [report({ finalDisplayedUrl: `${SITE}/login` }), /ended at .*\/login/],
    [report({ requests: [{ url: `${SITE}/api/new/`, statusCode: 501 }] }), /501 for .*\/api\/new\//],
    [report({ requests: [{ url: `${SITE}/assets/a.js`, statusCode: -1 }] }), /-1 for .*a\.js/],
    [report({ errors: [{ source: "exception", description: "Error: made up" }] }), /error in the page: Error: made up/],
    [{ ...report(), runtimeError: { code: "NO_FCP" } }, /NO_FCP/],
    [null, /no reports/],
  ];
  for (const [input, says] of cases) {
    const run = check(input);
    assert.equal(run.status, 1);
    assert.match(run.stderr, says);
  }
});
