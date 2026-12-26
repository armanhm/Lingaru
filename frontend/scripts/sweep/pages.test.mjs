import { test } from "node:test";
import assert from "node:assert/strict";
import { DETAIL_ROUTES, ROUTES, resolveDetailRoutes } from "./pages.mjs";

test("detail route names are unique and do not clash with plain routes", () => {
  const names = DETAIL_ROUTES.map((r) => r.name);
  assert.equal(new Set(names).size, names.length);
  for (const name of names) assert.ok(!ROUTES.includes(name), name);
});

test("a resolver returning null is skipped and reported", async () => {
  const routes = [
    { name: "a", resolve: async () => "a/1" },
    { name: "b", resolve: async () => null },
    { name: "c", resolve: async () => { throw new Error("boom"); } },
  ];
  const { resolved, skipped } = await resolveDetailRoutes({}, routes);
  assert.deepEqual(resolved, [{ name: "a", path: "a/1" }]);
  assert.deepEqual(skipped.map((s) => s.name), ["b", "c"]);
  assert.match(skipped[1].reason, /boom/);
});

test("the topic and lesson resolvers read the first topic and its first lesson", async () => {
  const seen = [];
  const api = {
    get: async (path) => {
      seen.push(path);
      if (path === "/content/topics/") return [{ id: 7 }];
      if (path === "/content/topics/7/") return { id: 7, lessons: [{ id: 42 }] };
      if (path === "/grammar/topics/") return [{ slug: "passe-compose" }];
      if (path === "/news/") return { count: 1, results: [{ id: 9 }], topics: [] };
      throw new Error(path);
    },
  };
  const { resolved } = await resolveDetailRoutes(api);
  assert.deepEqual(resolved.map((r) => r.path), ["topics/7", "lesson/42", "grammar/topics/passe-compose", "dictionary?word=bonjour", "news/9", "grammar/library"]);
});

test("a topic list with no lessons skips the lesson route", async () => {
  const answers = { "/content/topics/": [{ id: 1 }], "/content/topics/1/": { lessons: [] }, "/grammar/topics/": [], "/news/": { results: [] } };
  const api = { get: async (path) => answers[path] };
  const { resolved, skipped } = await resolveDetailRoutes(api);
  assert.deepEqual(skipped.map((s) => s.name), ["lesson", "grammar-topic", "news-article"]);
  assert.equal(resolved.length, 3);
});
