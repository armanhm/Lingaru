// Fails when Lighthouse did not see the page it was sent to: the page ended at
// another address (the sign-in form), a call to the API failed (an error state,
// or a call without a mock in e2e/support/mockApi.js) or the page threw an error.
// Such a page loads less script, so it would pass every budget.
// Usage: node scripts/checks/lighthouse-pages.mjs [reports dir] (default
// .lighthouseci, after "lhci collect").
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const dir = process.argv[2] || fileURLToPath(new URL("../../.lighthouseci", import.meta.url));

function faults({ requestedUrl, finalDisplayedUrl, runtimeError, audits }) {
  const found = [];
  if (runtimeError) found.push(`Lighthouse stopped: ${runtimeError.code}`);
  if (finalDisplayedUrl !== requestedUrl) found.push(`ended at ${finalDisplayedUrl}`);
  const { origin } = new URL(requestedUrl);
  const requests = audits["network-requests"]?.details?.items;
  if (!requests?.length) found.push("no list of its requests");
  for (const { url, statusCode } of requests ?? []) {
    if (url.startsWith(`${origin}/`) && !(statusCode >= 200 && statusCode < 400)) found.push(`${statusCode} for ${url}`);
  }
  // Failed requests are read above; the fonts' server being away is no fault of the page.
  for (const { source, description } of audits["errors-in-console"]?.details?.items ?? []) {
    if (source !== "network") found.push(`error in the page: ${description}`);
  }
  return found;
}

let files;
try {
  files = readdirSync(dir).filter((f) => /^lhr-.*\.json$/.test(f));
} catch {
  files = [];
}
if (!files.length) {
  console.error(`check:lighthouse: no reports in ${dir}; run "lhci collect" first.`);
  process.exit(1);
}
let failed = false;
for (const file of files) {
  const report = JSON.parse(readFileSync(join(dir, file), "utf8"));
  for (const fault of faults(report)) {
    failed = true;
    console.error(`check:lighthouse: ${report.requestedUrl}: ${fault}`);
  }
}
if (failed) process.exit(1);
console.log(`check:lighthouse: ok (${files.length} pages)`);
