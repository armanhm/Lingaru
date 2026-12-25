// Fails when a built CSS rule has only one of backdrop-filter and
// -webkit-backdrop-filter: Chromium and Firefox read only the plain one,
// Safari before 18 only the prefixed one, so the glass would lose its blur (or
// keep it under "reduce transparency") in one of them.
// Usage: node scripts/checks/blur-pair-in-build.mjs [assets dir]
// (default dist/assets, after "npm run build").
import { readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const assets = process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), "../../dist/assets");
const PLAIN = "backdrop-filter";
const PREFIXED = "-webkit-backdrop-filter";

// Every rule of a stylesheet as { selector, names }, names being the
// properties it declares itself. Nested rules count apart from their parent,
// and strings, comments and escapes are stepped over.
function rules(css) {
  const done = [];
  const open = [{ selector: "", names: new Set() }];
  const tokens = /\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\\[\s\S]|[{};]/g;
  let from = 0;
  for (const { 0: token, index } of css.matchAll(tokens)) {
    if (!"{};".includes(token)) continue;
    const text = css.slice(from, index).replace(/\/\*[\s\S]*?\*\//g, "").trim();
    from = index + 1;
    if (token === "{") {
      open.push({ selector: text, names: new Set() });
      continue;
    }
    const name = text.match(/^([\w-]+)\s*:/);
    if (name) open.at(-1).names.add(name[1].toLowerCase());
    if (token === "}" && open.length > 1) done.push(open.pop());
  }
  return done;
}

let files;
try {
  files = readdirSync(assets).filter((f) => f.endsWith(".css"));
} catch {
  files = [];
}
if (!files.length) {
  console.error(`check:build: no CSS files in ${assets}; run "npm run build" first.`);
  process.exit(1);
}

let pairs = 0;
const broken = [];
for (const file of files) {
  for (const { selector, names } of rules(readFileSync(join(assets, file), "utf8"))) {
    if (names.has(PLAIN) && names.has(PREFIXED)) pairs += 1;
    else if (names.has(PLAIN)) broken.push(`${file}: ${selector} has no ${PREFIXED}`);
    else if (names.has(PREFIXED)) broken.push(`${file}: ${selector} has no ${PLAIN}`);
  }
}
if (broken.length) {
  console.error(`check:build: ${broken.length} built rules have only one of the two blur properties:`);
  for (const line of broken) console.error(`  ${line}`);
  console.error(`In the source, write ${PREFIXED} first and ${PLAIN} after it: the other order loses the plain one.`);
  process.exit(1);
}
console.log(`check:build: ok (${files.length} CSS files, ${pairs} rules with both blur properties)`);
