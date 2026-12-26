/*
 * Serves the built app (dist/) the way nginx does: files compressed with gzip
 * at nginx's level, and index.html for every address of the app.
 *
 *   node e2e/support/server.mjs [--port=5211] [--signed-in]
 *
 * The smoke tests answer the API in the browser, so here an API call is
 * answered 501: it never reaches a real backend, which `vite preview` would
 * allow through the dev server's proxy. With --signed-in (the Lighthouse
 * audit, lighthouserc.json) the made-up API of mockApi.js answers instead, and
 * every page but the public ones opens with that learner's tokens stored.
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { createMockApi } from "./mockApi.js";

const DIST = fileURLToPath(new URL("../../dist/", import.meta.url));
const TYPES = {
  ".css": "text/css",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".json": "application/json",
  ".svg": "image/svg+xml",
};
const PUBLIC_PAGES = ["/login", "/register"];

const { values } = parseArgs({
  options: { port: { type: "string", default: "5211" }, "signed-in": { type: "boolean", default: false } },
});
const api = values["signed-in"] ? createMockApi() : null;

function send(req, res, status, type, content, more = {}) {
  const headers = { "Content-Type": type, Vary: "Accept-Encoding", ...more };
  // What is not in TYPES (a picture, a sound) is compressed already.
  const zip = Object.values(TYPES).includes(type) && /\bgzip\b/.test(req.headers["accept-encoding"] ?? "");
  if (zip) headers["Content-Encoding"] = "gzip";
  res.writeHead(status, headers).end(zip ? gzipSync(content, { level: 5 }) : content);
}

async function answerApi(req, res, path) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const sent = Buffer.concat(chunks).toString();
  const call = {
    method: req.method,
    path,
    body: sent ? JSON.parse(sent) : null,
    token: req.headers.authorization?.replace("Bearer ", ""),
  };
  const { status, body, headers } = api ? api.answer(call) : { status: 501, body: { detail: "This server has no API" } };
  if (status === 501) console.error(`No answer for ${call.method} ${path}`);
  send(req, res, status, TYPES[".json"], JSON.stringify(body), headers);
}

// The tokens go in before the app's own scripts run.
function signedInPage(html) {
  const { access, refresh } = api.tokens();
  const store = `localStorage.setItem("access_token","${access}");localStorage.setItem("refresh_token","${refresh}")`;
  return html.replace("<head>", `<head><script>${store}</script>`);
}

const server = createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url, "http://localhost");
    if (pathname.startsWith("/api/")) {
      await answerApi(req, res, pathname.slice("/api".length));
      return;
    }
    const type = TYPES[extname(pathname)] ?? "application/octet-stream";
    if (extname(pathname)) {
      const file = await readFile(join(DIST, normalize(decodeURIComponent(pathname)))).catch(() => null);
      if (file) send(req, res, 200, type, file);
      else send(req, res, 404, "text/plain", "Not found");
      return;
    }
    const html = await readFile(join(DIST, "index.html"), "utf8");
    send(req, res, 200, TYPES[".html"], api && !PUBLIC_PAGES.includes(pathname) ? signedInPage(html) : html);
  } catch (error) {
    console.error(error);
    if (!res.headersSent) send(req, res, 500, "text/plain", "Error");
  }
});

server.listen(Number(values.port), "127.0.0.1", () => console.log(`Serving dist on port ${values.port}`));
