// Routes covered by the sweep. "login" runs logged out; every other route
// runs with the demo user's tokens in localStorage.
export const ROUTES = [
  "login",
  "dashboard",
  "topics",
  "practice/srs",
  "assistant",
  "agents",
  "discover",
  "news",
  "dictionary",
  "grammar",
  "exam-prep",
  "mini-games",
  "our-notes",
  "my-notes",
  "progress",
  "settings",
];

export const THEMES = ["light", "dark"];

export const VIEWPORTS = {
  desktop: { width: 1440, height: 900 },
  mobile: { width: 390, height: 844 },
};

export const PUBLIC_ROUTES = new Set(["login"]);

// Routes that need an id found in the data. `resolve(api)` returns a path
// (without a leading slash) or null to skip the route. `api.get(path)` is a
// GET against the API with the sweep user's token; resolvers never write and
// never call a language-model, speech or other external service. Later
// stages add grammar-topic, dictionary-entry and news-article.
const asList = (data) => (Array.isArray(data) ? data : (data?.results ?? []));

export const DETAIL_ROUTES = [
  {
    name: "topic",
    async resolve(api) {
      const topic = asList(await api.get("/content/topics/"))[0];
      return topic ? `topics/${topic.id}` : null;
    },
  },
  {
    name: "lesson",
    async resolve(api) {
      for (const summary of asList(await api.get("/content/topics/"))) {
        const topic = await api.get(`/content/topics/${summary.id}/`);
        const lesson = topic?.lessons?.[0];
        if (lesson) return `lesson/${lesson.id}`;
      }
      return null;
    },
  },
  {
    name: "grammar-topic",
    async resolve(api) {
      const data = await api.get("/grammar/topics/");
      const topic = asList(data)[0];
      return topic?.slug ? `grammar/topics/${topic.slug}` : null;
    },
  },
  {
    // A fixed path (no id to find, no request here). The page looks the word
    // up itself, so the demo account needs "bonjour" in the dictionary cache.
    name: "dictionary-entry",
    async resolve() {
      return "dictionary?word=bonjour";
    },
  },
  {
    name: "news-article",
    async resolve(api) {
      const data = await api.get("/news/");
      const article = (data?.results?.articles ?? data?.articles ?? [])[0];
      return article?.id ? `news/${article.id}` : null;
    },
  },
  {
    name: "grammar-library",
    async resolve() {
      return "grammar/library";
    },
  },
];

// Resolves every detail route. A resolver that returns null, or throws, is
// skipped with a reason, so the run reports it instead of failing.
export async function resolveDetailRoutes(api, routes = DETAIL_ROUTES) {
  const resolved = [];
  const skipped = [];
  for (const { name, resolve } of routes) {
    try {
      const routePath = await resolve(api);
      if (routePath) resolved.push({ name, path: routePath });
      else skipped.push({ name, reason: "no matching data" });
    } catch (err) {
      skipped.push({ name, reason: `resolver failed: ${err.message}` });
    }
  }
  return { resolved, skipped };
}
