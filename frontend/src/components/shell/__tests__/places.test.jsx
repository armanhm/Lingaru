import { describe, it, expect } from "vitest";
import appSource from "../../../App.jsx?raw";
import en from "../../../locales/en.json";
import fr from "../../../locales/fr.json";
import * as places from "../places";
import { PLACES, HUB_ITEMS, placeFor, hubItemsFor, hubItemsForUser, hubPagesForUser, pageFor } from "../places";

// Every path the old sidebar and its user menu linked to, with the filters
// they had (`languages`, `tcf`). The new shell must still reach each one from
// a place or a hub, or from the dictionary search ("/dictionary").
const OLD_NAV = [
  { to: "/today", languages: ["fr"] },
  { to: "/report", languages: ["fr"], tcf: true },
  { to: "/" },
  { to: "/my-notes" },
  { to: "/topics" },
  { to: "/discover" },
  { to: "/news" },
  { to: "/assistant" },
  { to: "/agents" },
  { to: "/dictionary" },
  { to: "/our-notes", languages: ["en"] },
  { to: "/progress" },
  { to: "/practice/dictation" },
  { to: "/practice/pronunciation" },
  { to: "/practice/conjugation" },
  { to: "/practice/srs" },
  { to: "/mini-games" },
  { to: "/grammar" },
  { to: "/exam-prep" },
  // The user menu: Settings (account, theme, mode) and Log out.
  { to: "/settings" },
  { to: "logout" },
];

// The routes of the real route table, made concrete (`:id` becomes `1`).
function appRoutes() {
  return [...appSource.matchAll(/path="([^"]+)"/g)]
    .map((m) => m[1])
    .map((p) => (p.startsWith("/") ? p : `/${p}`))
    .map((p) => p.replace(/:[a-zA-Z]+/g, "1"));
}

describe("places", () => {
  it("the menu has five places in order", () => {
    expect(PLACES).toEqual([
      { key: "today", to: "/today" },
      { key: "practice", to: "/practice" },
      { key: "read", to: "/read" },
      { key: "ask", to: "/ask" },
      { key: "you", to: "/you" },
    ]);
  });

  it("marks the current place for deep pages", () => {
    const cases = {
      "/": "today",
      "/today": "today",
      "/today/session": "today",
      "/today/review": "today",
      "/dashboard": "today",
      "/practice": "practice",
      "/practice/dictation": "practice",
      "/practice/quiz/3": "practice",
      "/mini-games/match-pairs": "practice",
      "/grammar/topics/passe-compose": "practice",
      "/exam-prep/oral/9": "practice",
      "/read": "read",
      "/news/3": "read",
      "/discover": "read",
      "/topics/2": "read",
      "/lesson/5": "read",
      "/our-notes/review/4": "read",
      "/documents": "read",
      "/ask": "ask",
      "/assistant": "ask",
      "/agents/translator": "ask",
      "/you": "you",
      "/progress/mistakes": "you",
      "/report": "you",
      "/my-notes/new": "you",
      "/settings": "you",
    };
    for (const [path, key] of Object.entries(cases)) {
      expect(placeFor(path), path).toBe(key);
    }
  });

  it("matches as the router does: without case and ignoring a trailing slash", () => {
    expect(placeFor("/Progress/")).toBe("you");
    expect(placeFor("/NEWS/3")).toBe("read");
  });

  it("gives no place to the dictionary, and does not match a prefix inside a segment", () => {
    expect(placeFor("/dictionary")).toBeNull();
    expect(placeFor("/dictionary?word=x".split("?")[0])).toBeNull();
    expect(placeFor("/todays")).toBeNull();
    expect(placeFor("/discover/more")).toBeNull();
  });

  it("placeFor covers every route in App.jsx", () => {
    const skip = new Set(["/login", "/register", "/dictionary", "/*"]);
    const routes = appRoutes().filter((p) => !skip.has(p));
    expect(routes.length).toBeGreaterThan(40);
    for (const path of routes) {
      expect(placeFor(path), path).not.toBeNull();
    }
    // The hubs are routes too.
    for (const { to } of PLACES) expect(routes).toContain(to);
  });

  // A page declares its own surface at its route (Surface.jsx); places.js
  // keeps no list of the pages on the sky.
  it("places.js no longer exports REDESIGNED or onGlassSheet", () => {
    expect(places).not.toHaveProperty("REDESIGNED");
    expect(places).not.toHaveProperty("onGlassSheet");
  });

  it("each hub item has a label, a line and a drawn icon", () => {
    for (const [place, items] of Object.entries(HUB_ITEMS)) {
      expect(["practice", "read", "ask", "you"]).toContain(place);
      for (const item of items) {
        expect(item.labelKey, place).toBeTruthy();
        expect(item.lineKey, place).toBeTruthy();
        expect(typeof item.icon, item.labelKey).toBe("function");
        expect(Boolean(item.to) !== Boolean(item.action), item.labelKey).toBe(true);
      }
    }
  });

  it("each page has a few words for the panel beside the menu, in both languages", () => {
    const read = (locale, key) => key.split(".").reduce((o, k) => o?.[k], locale);
    const pages = Object.values(HUB_ITEMS).flat().filter((it) => it.to);
    expect(pages).toHaveLength(18);
    for (const { hintKey, to } of pages) {
      for (const locale of [en, fr]) {
        expect(read(locale, hintKey ?? ""), to).toMatch(/^\p{Lu}[^.]{5,28}$/u);
      }
    }
    expect(read(en, HUB_ITEMS.practice.find((it) => it.to === "/practice/srs").hintKey)).toBe("A short set each day");
    expect(read(fr, HUB_ITEMS.you.find((it) => it.to === "/my-notes").hintKey)).toBe("Ce que tu as noté");
  });

  it("hubs filter by language and tcf", () => {
    const targets = (place, opts) => hubItemsFor(place, opts).map((it) => it.to ?? it.action);
    const english = { mode: "general", language: "en", tcf: false };
    expect(targets("you", english)).not.toContain("/report");
    expect(targets("read", english)).toContain("/our-notes");

    const french = { mode: "general", language: "fr", tcf: true };
    expect(targets("you", french)).toContain("/report");
    expect(targets("read", french)).not.toContain("/our-notes");

    expect(targets("you", { ...french, tcf: false })).not.toContain("/report");
    expect(targets("you", french)).toEqual([
      "/progress", "/report", "/progress/mistakes", "/my-notes", "/settings", "logout",
    ]);
    expect(targets("ask", french)).toEqual(["/assistant", "/agents"]);
    expect(targets("read", english)).toEqual(["/news", "/discover", "/topics", "/our-notes"]);
  });

  it("exam mode leads Practice with exam practice; other modes put it last", () => {
    const practice = (mode) => hubItemsFor("practice", { mode, language: "fr", tcf: false }).map((it) => it.to ?? it.action);
    const rest = [
      "/practice/dictation", "/practice/pronunciation", "/practice/conjugation",
      "/practice/srs", "review", "/mini-games", "/grammar",
    ];
    expect(practice("exam")).toEqual(["/exam-prep", ...rest]);
    expect(practice("general")).toEqual([...rest, "/exam-prep"]);
    expect(practice("agentic")).toEqual([...rest, "/exam-prep"]);
  });

  it("nothing the old sidebar reached becomes unreachable", () => {
    for (const language of ["fr", "en"]) {
      for (const tcf of [true, false]) {
        for (const mode of ["general", "exam", "agentic"]) {
          const opts = { mode, language, tcf };
          const reachable = new Set([
            ...PLACES.map((p) => p.to),
            ...["practice", "read", "ask", "you"].flatMap((place) =>
              hubItemsFor(place, opts).map((it) => it.to ?? it.action),
            ),
            "/dictionary", // the dictionary search links to the full page
            "/", // the wordmark
          ]);
          const old = OLD_NAV.filter(
            (it) => (!it.languages || it.languages.includes(language)) && (!it.tcf || tcf),
          );
          for (const { to } of old) {
            expect(reachable.has(to), `${to} for ${language} tcf=${tcf} ${mode}`).toBe(true);
          }
        }
      }
    }
  });
});

describe("the pages under a place in the left menu", () => {
  const learners = {
    french: { mode: "general", target_language: "fr" },
    tcf: { mode: "exam", target_language: "fr", tcf_target_nclc: 7 },
    english: { mode: "agentic", target_language: "en" },
    bare: {},
  };

  it("are the links of the place's own page, in its order, without its actions", () => {
    for (const [name, user] of Object.entries(learners)) {
      for (const place of ["practice", "read", "ask", "you"]) {
        const tiles = hubItemsForUser(place, user);
        expect(hubPagesForUser(place, user), `${name} ${place}`).toEqual(tiles.filter((it) => it.to));
      }
    }
    const to = (place, user) => hubPagesForUser(place, user).map((it) => it.to);
    expect(to("practice", learners.tcf)[0]).toBe("/exam-prep");
    expect(to("practice", learners.french).at(-1)).toBe("/exam-prep");
    expect(to("you", learners.tcf)).toContain("/report");
    expect(to("you", learners.french)).not.toContain("/report");
    expect(to("read", learners.english)).toContain("/our-notes");
    expect(to("read", learners.french)).not.toContain("/our-notes");
    expect(to("you", learners.french)).not.toContain(undefined);
    expect(hubPagesForUser("today", learners.french)).toEqual([]);
  });

  it("say which of them a URL is on: the closest one, or none", () => {
    const you = hubPagesForUser("you", learners.tcf);
    const at = (path, items) => pageFor(path, items)?.to ?? null;
    expect(at("/progress", you)).toBe("/progress");
    expect(at("/progress/mistakes", you)).toBe("/progress/mistakes");
    expect(at("/settings/appearance", you)).toBe("/settings");
    expect(at("/Settings/", you)).toBe("/settings");
    expect(at("/you", you)).toBeNull();
    const read = hubPagesForUser("read", learners.french);
    expect(at("/news/3", read)).toBe("/news");
    expect(at("/newsletter", read)).toBeNull();
  });
});
