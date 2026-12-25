// npm run stills -- <slug> [--out <folder>]: one picture per scene in both shapes, and an overview of each
// shape. Works before any voice exists, with assumed lengths.
import { mkdirSync, rmSync } from "node:fs";
import { renderStill, selectComposition } from "@remotion/renderer";
import { loadScript } from "../src/script/load.mjs";
import { stillFrames } from "../src/script/stills.mjs";
import { options, root, SHAPES, withBrowser } from "./browser.mjs";

async function renderStills(slug, folder) {
  const { script, timeline } = loadScript(slug);
  const out = `${folder}/stills/${slug}`;
  await withBrowser({ script, voice: null }, async (remotion) => {
    rmSync(out, { recursive: true, force: true });
    mkdirSync(out, { recursive: true });
    const draw = async (id, frame, file) => {
      const composition = await selectComposition({ ...remotion, id });
      await renderStill({ ...remotion, composition, frame, output: `${out}/${file}` });
      console.log(`${out}/${file}`);
    };
    for (const shape of SHAPES) {
      for (const { name, frame } of stillFrames(timeline)) await draw(`${slug}-${shape}`, frame, `${name}-${shape}.png`);
      await draw(`${slug}-sheet-${shape}`, 0, `sheet-${shape}.png`);
    }
  });
}

try {
  const { slug, out } = options({ out: `${root}out` });
  if (!slug) throw new Error("Which video? npm run stills -- <slug>");
  await renderStills(slug, out);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
