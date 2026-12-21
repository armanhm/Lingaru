// The UI kit (npm run kit, npm run kit:build): the board at kit.html, built
// to dist-kit/ with relative paths so the folder opens from any static server.
// Its one difference from the app's build: the API client is the fake one.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { normalize } from "node:path";

const REAL_CLIENT = normalize(fileURLToPath(new URL("./src/api/client.js", import.meta.url)));
const FAKE_CLIENT = normalize(fileURLToPath(new URL("./src/kit/fakeClient.js", import.meta.url)));

// Every import that resolves to src/api/client.js gets src/kit/fakeClient.js,
// whatever its specifier ("./client", "../api/client"); nothing else changes.
export function fakeApiClient() {
  return {
    name: "lingaru-kit-fake-client",
    enforce: "pre",
    async resolveId(source, importer, options) {
      if (!importer || !/client(\.js)?$/.test(source)) return null;
      if (normalize(importer) === FAKE_CLIENT) return null;
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
      return resolved && normalize(resolved.id) === REAL_CLIENT ? FAKE_CLIENT : null;
    },
  };
}

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "./",
  // Its own dependency cache: the app's dev server keeps Vite's default
  // node_modules/.vite, and a shared one let either server's restart leave
  // the other serving outdated dependencies (a blank page).
  cacheDir: "node_modules/.vite-kit",
  plugins: [fakeApiClient(), react(), tailwindcss()],
  server: { port: 5180, open: "/kit.html" },
  build: {
    outDir: "dist-kit",
    emptyOutDir: true,
    rollupOptions: { input: fileURLToPath(new URL("./kit.html", import.meta.url)) },
  },
});
