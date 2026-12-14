// Fails when the UI kit (src/kit, marker data-ui-kit) leaked into the
// production bundle. Usage: node scripts/checks/no-gallery-in-build.mjs [assets dir]
// (default dist/assets, after "npm run build").
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const assets = process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), "../../dist/assets");
const MARKER = "data-ui-kit";

let files;
try {
  files = readdirSync(assets).filter((f) => f.endsWith(".js"));
} catch {
  console.error(`check:build: ${assets} not found; run "npm run build" first.`);
  process.exit(1);
}
const leaked = files.filter((f) => readFileSync(join(assets, f), "utf8").includes(MARKER));
if (leaked.length) {
  console.error(`check:build: "${MARKER}" found in the production bundle: ${leaked.join(", ")}`);
  process.exit(1);
}
console.log(`check:build: ok (${files.length} JS files, no UI kit)`);
