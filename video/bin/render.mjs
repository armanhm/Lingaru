// npm run render -- <slug> [--voice <folder>]: the two MP4s with the voice, and a cover for
// each. Needs a complete voice; --voice takes it from another folder, for a test.
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { loadScript, loadVoice, voiceFolder } from "../src/script/load.mjs";
import { coverFrame } from "../src/script/stills.mjs";
import { root, SHAPES, withBrowser } from "./browser.mjs";

async function render(slug, folder) {
  const { script } = loadScript(slug);
  const { voice, timeline } = loadVoice(script, folder);
  const out = `${root}out`;
  mkdirSync(out, { recursive: true });
  console.log(`${slug}: ${timeline.seconds.toFixed(1)} s`);
  await withBrowser(
    { script, voice },
    async (options) => {
      for (const shape of SHAPES) {
        const name = `${out}/${slug}-${shape}`;
        const composition = await selectComposition({ ...options, id: `${slug}-${shape}` });
        await renderMedia({
          ...options,
          composition,
          codec: "h264",
          // PNG frames and BT.709 keep the app's colours exact; yuv420p plays everywhere.
          imageFormat: "png",
          colorSpace: "bt709",
          pixelFormat: "yuv420p",
          concurrency: 2,
          outputLocation: `${name}.mp4`,
        });
        console.log(`${name}.mp4`);
        // JPEG, because YouTube refuses a cover over 2 MB.
        await renderStill({
          ...options,
          composition,
          frame: coverFrame(timeline),
          imageFormat: "jpeg",
          jpegQuality: 92,
          output: `${name}-cover.jpg`,
        });
        console.log(`${name}-cover.jpg`);
      }
    },
    { publicDir: folder },
  );
}

try {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { voice: { type: "string" } } });
  const [slug] = positionals;
  if (!slug) throw new Error("Which video? npm run render -- <slug>");
  await render(slug, voiceFolder(slug, values.voice && resolve(values.voice)));
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
