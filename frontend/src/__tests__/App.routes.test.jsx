import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/*
 * The app's real route table (App.jsx), rendered at a path. Only the
 * router's invariants are checked here: lazy pages load, every route renders
 * where its own declaration says (read from the table, so moving a page
 * never edits this file), redirects and landings lead where they should,
 * unknown paths reach NotFound, matching ignores case and a trailing slash.
 * Where a given page sits is checked in that page's own test (shellRoute).
 * The providers and most pages are stand-ins, so the test reads the table
 * and the shell, not the pages.
 */

const { passthrough, page } = vi.hoisted(() => ({
  passthrough: ({ children }) => children,
  page: (name) => ({ default: () => name + " page" }),
}));
const authValue = vi.hoisted(() => ({
  user: { username: "ada", mode: "general", target_language: "en" },
  loading: false,
  logout: () => {},
}));
vi.mock("../contexts/AuthContext", () => ({
  AuthProvider: passthrough,
  useAuth: () => authValue,
}));
vi.mock("../contexts/SkyContext", () => ({
  SkyProvider: passthrough,
  useSky: () => ({ phase: "day", weather: "clear", dark: false, theme: "sky", setTheme: vi.fn() }),
}));
vi.mock("../contexts/LanguageContext", () => ({ LanguageProvider: passthrough, useLanguage: () => ({}) }));
vi.mock("../contexts/ModeContext", () => ({ ModeProvider: passthrough, useMode: () => ({}) }));
vi.mock("../contexts/ToastContext", () => ({ ToastProvider: passthrough, useToast: () => ({}) }));
vi.mock("../components/OnboardingModal", () => ({ default: () => null }));

vi.mock("../pages/Progress", () => page("Progress"));
vi.mock("../pages/MistakeJournal", () => page("MistakeJournal"));
vi.mock("../pages/Topics", () => page("Topics"));
vi.mock("../pages/TopicDetail", () => page("TopicDetail"));
vi.mock("../pages/LessonDetail", () => page("LessonDetail"));
vi.mock("../pages/GrammarHub", () => page("GrammarHub"));
vi.mock("../pages/GrammarLibrary", () => page("GrammarLibrary"));
vi.mock("../pages/GrammarTopic", () => page("GrammarTopic"));
vi.mock("../pages/GrammarDrill", () => page("GrammarDrill"));
vi.mock("../pages/Assistant", () => page("Assistant"));
vi.mock("../pages/NewsArticle", () => page("NewsArticle"));
vi.mock("../pages/News", () => page("News"));
vi.mock("../pages/Today", () => page("Today"));
vi.mock("../pages/Settings", () => page("Settings"));
vi.mock("../pages/dictionary", () => page("Dictionary"));

// The pages above are stand-ins: each renders "<Name> page", Name as App.jsx
// calls it, so a route of the table can be found on screen.
const STAND_INS = new Set(["Progress", "MistakeJournal", "Topics", "TopicDetail", "LessonDetail", "GrammarHub", "GrammarLibrary", "GrammarTopic", "GrammarDrill", "Assistant", "NewsArticle", "News", "Today", "Settings", "Dictionary"]);

import App from "../App";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import en from "../locales/en.json";
import { shellRoutes } from "../test/routeTable";

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

const sheet = () => screen.getByRole("main").querySelector(".page-sheet");
const column = () => screen.getByRole("main").querySelector("[data-column]");

beforeEach(() => {
  window.matchMedia = vi.fn((query) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

describe("App routes: lazy pages", () => {
  it("renders a lazy page after the suspense fallback", async () => {
    renderAt("/topics");
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    expect(await screen.findByText("Topics page")).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("App routes: each route renders where it declares", () => {
  // Every stand-in route of the table, its parameters filled in.
  const routes = shellRoutes()
    .map((r) => ({ ...r, name: r.element.match(/<([A-Z]\w*) \/>/g)?.at(-1)?.slice(1, -3) }))
    .filter((r) => !r.path.startsWith("(") && STAND_INS.has(r.name));

  // Only that there are some: which kinds there are changes as pages move.
  it("finds stand-in routes in the table", () => {
    expect(routes.length).toBeGreaterThan(0);
  });

  it("sky: no sheet, no column; a plain Surface: the sheet; the column group: the column on the sheet; fill: main does not scroll", async () => {
    for (const { path, element, inGroup, name } of routes) {
      const view = renderAt("/" + path.replace(/:\w+/g, "1"));
      const text = await screen.findByText(`${name} page`, {}, { timeout: 3000 });
      expect(screen.getAllByRole("main"), path).toHaveLength(1);
      if (inGroup) {
        expect(column(), path).toContainElement(text);
        expect(sheet(), path).toContainElement(column());
      } else if (/^<Surface sky[\s>]/.test(element)) {
        expect(sheet(), path).toBeNull();
        expect(column(), path).toBeNull();
      } else {
        expect(sheet(), path).toContainElement(text);
        expect(column(), path).toBeNull();
      }
      if (/^<Surface[^>]*\bfill\b/.test(element)) expect(screen.getByRole("main"), path).toHaveClass("overflow-hidden");
      view.unmount();
    }
  });

  it("opens the four hubs, each titled with its place", async () => {
    for (const [path, name] of [["/practice", "Practice"], ["/read", "Read"], ["/ask", "Ask"], ["/you", "You"]]) {
      const view = renderAt(path);
      expect(await screen.findByRole("heading", { level: 1, name }), path).toBeInTheDocument();
      expect(screen.getAllByRole("main"), path).toHaveLength(1);
      view.unmount();
    }
  });
});

describe("App routes: redirects, landings and unknown paths", () => {
  it("/dashboard leads to Today in every mode", async () => {
    for (const mode of ["general", "exam", "agentic"]) {
      authValue.user = { username: "ada", mode, target_language: "en" };
      const view = renderAt("/dashboard");
      expect(await screen.findByText("Today page"), mode).toBeInTheDocument();
      view.unmount();
    }
    authValue.user = { username: "ada", mode: "general", target_language: "en" };
  });

  it("/ leads to Today in general and exam modes and to the Assistant in agentic mode", async () => {
    for (const [mode, text] of [["general", "Today page"], ["exam", "Today page"], ["agentic", "Assistant page"]]) {
      authValue.user = { username: "ada", mode, target_language: "en" };
      const view = renderAt("/");
      expect(await screen.findByText(text), mode).toBeInTheDocument();
      view.unmount();
    }
    authValue.user = { username: "ada", mode: "general", target_language: "en" };
  });

  it("waits on the sky while a new learner picks a mode, then leads to that mode's landing", async () => {
    authValue.user.mode = null;
    try {
      const view = renderAt("/");
      // Nothing but the end padding (the menu's room) in the scroll area.
      expect(screen.getByRole("main").textContent).toBe("");
      expect(screen.getByRole("main").querySelector("a, button, h1, p")).toBeNull();
      authValue.user.mode = "agentic";
      view.rerender(
        <MemoryRouter initialEntries={["/"]}>
          <App />
        </MemoryRouter>,
      );
      expect(await screen.findByText("Assistant page")).toBeInTheDocument();
    } finally {
      authValue.user.mode = "general";
    }
  });

  it("an unknown path reaches NotFound, outside the shell", async () => {
    renderAt("/no-such-page/here");
    expect(await screen.findByText(en.common.notFound)).toBeInTheDocument();
    expect(document.getElementById("main-content")).toBeNull();
    expect(screen.queryByRole("navigation")).toBeNull();
  });

  it("no route imports the Dashboard: its page is gone", () => {
    const here = resolve(__dirname, "..");
    expect(existsSync(resolve(here, "pages/Dashboard.jsx"))).toBe(false);
    expect(readFileSync(resolve(here, "App.jsx"), "utf8")).not.toMatch(/pages\/Dashboard/);
    expect(readFileSync(resolve(here, "components/ModeLanding.jsx"), "utf8")).not.toMatch(/Dashboard/);
  });
});

describe("App routes: matching", () => {
  it("matches without case, as the router does", async () => {
    let view = renderAt("/Topics");
    expect(await screen.findByText("Topics page")).toBeInTheDocument();
    view.unmount();
    view = renderAt("/Practice");
    expect(await screen.findByRole("heading", { level: 1, name: "Practice" })).toBeInTheDocument();
    view.unmount();
  });

  it("ignores a trailing slash, on a page and on a child path", async () => {
    let view = renderAt("/progress/");
    expect(await screen.findByText("Progress page")).toBeInTheDocument();
    view.unmount();
    view = renderAt("/progress/mistakes/");
    expect(await screen.findByText("MistakeJournal page")).toBeInTheDocument();
    view.unmount();
  });
});
