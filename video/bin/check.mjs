// npm run check: checks every script and its assumed length. Renders nothing.
import { loadScript, scriptNames } from "../src/script/load.mjs";

for (const name of scriptNames()) {
  try {
    const { timeline } = loadScript(name);
    console.log(`${name}: right, about ${timeline.seconds.toFixed(1)} s`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
