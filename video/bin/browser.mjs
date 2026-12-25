// What stills and render share: their options, Remotion's bundle, its headless browser and a free port.
import { rmSync } from "node:fs";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { bundle } from "@remotion/bundler";
import { openBrowser } from "@remotion/renderer";

export const SHAPES = ["16x9", "9x16"];
export const root = fileURLToPath(new URL("..", import.meta.url));

// The slug and the folders of the command line, with what they are when not given.
export function options(folders) {
  const names = Object.keys(folders).map((name) => [name, { type: "string" }]);
  const { values, positionals } = parseArgs({ allowPositionals: true, options: Object.fromEntries(names) });
  const given = Object.entries(values).map(([name, folder]) => [name, resolve(folder)]);
  return { slug: positionals[0], ...folders, ...Object.fromEntries(given) };
}

// A port the system says is free, so that no other local server is ever disturbed.
const freePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer().on("error", reject);
    server.listen(0, () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

// Calls `work` with the options every Remotion call needs, and cleans up after it.
// `publicDir` is the folder of the recordings.
export async function withBrowser(inputProps, work, { publicDir } = {}) {
  const serveUrl = await bundle({ entryPoint: `${root}src/index.jsx`, publicDir });
  try {
    const puppeteerInstance = await openBrowser("chrome");
    try {
      await work({ serveUrl, inputProps, puppeteerInstance, port: await freePort() });
    } finally {
      await puppeteerInstance.close({ silent: true });
    }
  } finally {
    rmSync(serveUrl, { recursive: true, force: true });
  }
}
