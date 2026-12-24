// What stills and render share: Remotion's bundle, its headless browser and a free port.
import { rmSync } from "node:fs";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { bundle } from "@remotion/bundler";
import { openBrowser } from "@remotion/renderer";

export const SHAPES = ["16x9", "9x16"];
export const root = fileURLToPath(new URL("..", import.meta.url));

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
