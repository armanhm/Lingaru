import { readdirSync, readFileSync } from "node:fs";
import { checkScript } from "./check.mjs";
import { buildTimeline } from "./timeline.mjs";

const SCRIPTS = new URL("../../scripts/", import.meta.url);

export const scriptNames = () =>
  readdirSync(SCRIPTS)
    .filter((file) => file.endsWith(".json"))
    .map((file) => file.slice(0, -".json".length));

// The script and its timeline with assumed lengths, or an error that lists everything wrong.
export function loadScript(name) {
  if (!scriptNames().includes(name)) {
    throw new Error(`There is no script "${name}". Scripts: ${scriptNames().join(", ")}`);
  }
  let script;
  try {
    script = JSON.parse(readFileSync(new URL(`${name}.json`, SCRIPTS), "utf8"));
  } catch (error) {
    throw new Error(`${name}: not valid JSON (${error.message})`);
  }
  const errors = checkScript(script, name);
  if (errors.length > 0) throw new Error(errors.join("\n"));
  return { script, timeline: buildTimeline(script) };
}
