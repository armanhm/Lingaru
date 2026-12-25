// npm run check: checks every script and its assumed length. Renders nothing.
import { loadScript, scriptNames } from "../src/script/load.mjs";
import { isNearLimit, MAX_SECONDS } from "../src/script/timeline.mjs";

for (const name of scriptNames()) {
  try {
    const { timeline } = loadScript(name);
    console.log(`${name}: right, about ${timeline.seconds.toFixed(1)} s`);
    if (isNearLimit(timeline)) {
      console.warn(`${name}: warning, the voice may take it over ${MAX_SECONDS} s: make it shorter`);
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
