// npm run stills -- <slug>: one picture per scene in both shapes, and an overview of each
// shape. Works before any voice exists, with assumed lengths.
import { mkdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import { openBrowser, renderStill, selectComposition } from "@remotion/renderer";
import { loadScript } from "../src/script/load.mjs";
import { stillFrames } from "../src/script/stills.mjs";

const SHAPES = ["16x9", "9x16"];
const root = fileURLToPath(new URL("..", import.meta.url));

// A port the system says is free, so that no other local server is ever disturbed.
const freePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer().on("error", reject);
    server.listen(0, () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

async function renderStills(slug) {
  const { script, timeline } = loadScript(slug);
  const out = `${root}out/stills/${slug}`;
  const serveUrl = await bundle({ entryPoint: `${root}src/index.jsx` });
  const puppeteerInstance = await openBrowser("chrome");
  try {
    const inputProps = { script, voice: null };
    const options = { serveUrl, inputProps, puppeteerInstance, port: await freePort() };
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
  } finally {
    await puppeteerInstance.close({ silent: true });
    rmSync(serveUrl, { recursive: true, force: true });
  }
}

try {
  const slug = process.argv[2];
  if (!slug) throw new Error("Which video? npm run stills -- <slug>");
  await renderStills(slug);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
