// npm run stills -- <slug>: one picture per scene in both shapes, and an overview of each
// shape. Works before any voice exists, with assumed lengths.
import { mkdirSync, rmSync } from "node:fs";
import { renderStill, selectComposition } from "@remotion/renderer";
import { loadScript } from "../src/script/load.mjs";
import { stillFrames } from "../src/script/stills.mjs";
import { root, SHAPES, withBrowser } from "./browser.mjs";

async function renderStills(slug) {
  const { script, timeline } = loadScript(slug);
  const out = `${root}out/stills/${slug}`;
  await withBrowser({ script, voice: null }, async (options) => {
    rmSync(out, { recursive: true, force: true });
    mkdirSync(out, { recursive: true });
    const draw = async (id, frame, file) => {
      const composition = await selectComposition({ ...options, id });
      await renderStill({ ...options, composition, frame, output: `${out}/${file}` });
      console.log(`${out}/${file}`);
    };
    for (const shape of SHAPES) {
      for (const { name, frame } of stillFrames(timeline)) await draw(`${slug}-${shape}`, frame, `${name}-${shape}.png`);
      await draw(`${slug}-sheet-${shape}`, 0, `sheet-${shape}.png`);
    }
  });
}

try {
  const slug = process.argv[2];
  if (!slug) throw new Error("Which video? npm run stills -- <slug>");
  await renderStills(slug);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
