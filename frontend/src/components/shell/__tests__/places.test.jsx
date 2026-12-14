import { describe, it, expect } from "vitest";
import appSource from "../../../App.jsx?raw";
import { PLACES, REDESIGNED, HUB_ITEMS, placeFor, hubItemsFor, onGlassSheet } from "../places";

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
    const skip = new Set(["/login", "/register", "/dictionary", "/*", "/dev/ui"]);
    const routes = appRoutes().filter((p) => !skip.has(p));
    expect(routes.length).toBeGreaterThan(40);
    for (const path of routes) {
      expect(placeFor(path), path).not.toBeNull();
    }
    // The hubs are routes too.
    for (const { to } of PLACES) expect(routes).toContain(to);
  });

  it("non-redesigned pages sit on the glass sheet; the places and Today do not", () => {
    expect(REDESIGNED).toEqual(["/today", "/practice", "/read", "/ask", "/you"]);
    for (const path of REDESIGNED) expect(onGlassSheet(path), path).toBe(false);
    for (const path of ["/settings", "/progress", "/today/review", "/practice/dictation", "/news/3", "/dashboard", "/assistant"]) {
      expect(onGlassSheet(path), path).toBe(true);
    }
    expect(onGlassSheet("/Practice/")).toBe(false);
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
    const practice = (mode) => hubItemsFor("practice", { mode, language: "fr", tcf: false }).map((it) => it.to);
    const rest = [
      "/practice/dictation", "/practice/pronunciation", "/practice/conjugation",
      "/practice/srs", "/mini-games", "/grammar",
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
