// npm run render -- <slug> [--voice <folder>] [--out <folder>]: the two MP4s with the voice,
// and a cover for each. Needs a complete voice. The options are for a test: they read the
// voice, or write the videos, somewhere else.
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import { loadScript, loadVoice, voiceFolder } from "../src/script/load.mjs";
import { coverFrame } from "../src/script/stills.mjs";
import { options, root, SHAPES, withBrowser } from "./browser.mjs";
import { levelVoice, measure } from "./level.mjs";

const dB = (value) => `${value > 0 ? "+" : ""}${value.toFixed(1)} dB`;

async function render(slug, folder, out) {
  const { script } = loadScript(slug);
  const { voice, timeline } = loadVoice(script, folder);
  mkdirSync(out, { recursive: true });
  console.log(`${slug}: ${timeline.seconds.toFixed(1)} s`);
  const levelled = mkdtempSync(join(tmpdir(), "lingaru-voice-"));
  try {
    const { least, most, lowered } = levelVoice(voice, folder, levelled);
    console.log(`voice: each line changed by ${dB(least)} to ${dB(most)}, peaks lowered by ${lowered.toFixed(1)} dB at most`);
    await renderBoth({ slug, script, voice, timeline, out, publicDir: levelled });
  } finally {
    rmSync(levelled, { recursive: true, force: true });
  }
}

async function renderBoth({ slug, script, voice, timeline, out, publicDir }) {
  await withBrowser(
    { script, voice },
    async (remotion) => {
      for (const shape of SHAPES) {
        const name = `${out}/${slug}-${shape}`;
        const composition = await selectComposition({ ...remotion, id: `${slug}-${shape}` });
        await renderMedia({
          ...remotion,
          composition,
          codec: "h264",
          // PNG frames and BT.709 keep the app's colours exact; yuv420p plays everywhere.
          imageFormat: "png",
          colorSpace: "bt709",
          pixelFormat: "yuv420p",
          concurrency: 2,
          outputLocation: `${name}.mp4`,
        });
        const { loudness, peak } = measure(`${name}.mp4`);
        console.log(`${name}.mp4  (${loudness.toFixed(1)} LUFS, true peak ${peak.toFixed(1)} dB)`);
        // JPEG, because YouTube refuses a cover over 2 MB.
        await renderStill({
          ...remotion,
          composition,
          frame: coverFrame(timeline),
          imageFormat: "jpeg",
          jpegQuality: 92,
          output: `${name}-cover.jpg`,
        });
        console.log(`${name}-cover.jpg`);
      }
    },
    { publicDir },
  );
}

try {
  const { slug, voice, out } = options({ voice: null, out: `${root}out` });
  if (!slug) throw new Error("Which video? npm run render -- <slug>");
  await render(slug, voiceFolder(slug, voice), out);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
