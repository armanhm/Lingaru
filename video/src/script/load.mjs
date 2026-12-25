import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkScript } from "./check.mjs";
import { buildTimeline } from "./timeline.mjs";

const SCRIPTS = new URL("../../scripts/", import.meta.url);
const VOICES = fileURLToPath(new URL("../../voice/", import.meta.url));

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

export const voiceFolder = (slug, other) => other ?? join(VOICES, slug);

// The recordings and the timeline with their real lengths, or an error that says how to
// make what is missing.
export function loadVoice(script, folder) {
  const fail = (problem) => {
    throw new Error(`${problem}\nIn backend/: python manage.py voice_video ${script.slug}`);
  };
  const path = join(folder, "voice.json");
  if (!existsSync(path)) fail(`${script.slug}: there is no voice.json in ${folder}`);
  let voice = null;
  try {
    voice = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    // Said below, with the other ways a file can be damaged.
  }
  if (!Array.isArray(voice?.lines)) fail(`${path}: voice.json is damaged`);
  const timeline = buildTimeline(script, voice);
  voice.lines.forEach(({ text, file }, i) => {
    if (!file || !existsSync(join(folder, file))) fail(`${script.slug}: line ${i + 1} ("${text}"): ${file} is missing`);
  });
  return { voice, timeline };
}
