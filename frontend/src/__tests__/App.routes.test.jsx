import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/*
 * The app's real route table (App.jsx), rendered at a path: the shell puts
 * every page not yet redesigned on one glass sheet, and inside it a page keeps
 * the column or fills the sheet as its route is declared. The four hubs and
 * Today sit on the sky. The providers and most pages are stand-ins, so the
 * test reads the table and the shell, not the pages.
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
vi.mock("../pages/MistakeJournal", () => page("Mistakes"));
vi.mock("../pages/Topics", () => page("Topics"));
vi.mock("../pages/TopicDetail", () => page("Topic"));
vi.mock("../pages/LessonDetail", () => page("Lesson"));
vi.mock("../pages/GrammarHub", () => page("Grammar hub"));
vi.mock("../pages/GrammarLibrary", () => page("Grammar library"));
vi.mock("../pages/GrammarTopic", () => page("Grammar topic"));
vi.mock("../pages/GrammarDrill", () => page("Grammar drill"));
vi.mock("../pages/dictionary", () => page("Dictionary"));
vi.mock("../pages/Assistant", () => page("Assistant"));
vi.mock("../pages/NewsArticle", () => page("News article"));
vi.mock("../pages/News", () => page("News"));
vi.mock("../pages/Today", () => page("Today"));
vi.mock("../pages/Settings", () => page("Settings"));

import App from "../App";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

const sheet = () => screen.getByRole("main").querySelector(".page-sheet");
const column = () => screen.getByRole("main").querySelector("[data-column]");

describe("App routes: lazy pages", () => {
  beforeEach(() => {
    window.matchMedia = vi.fn((query) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
  });

  it("renders a lazy page after the suspense fallback", async () => {
    renderAt("/topics");
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    expect(await screen.findByText("Topics page")).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("App routes: the glass sheet and the column", () => {
  beforeEach(() => {
    window.matchMedia = vi.fn((query) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
  });

  it("puts a column page on the glass sheet with the column's padding", async () => {
    renderAt("/topics");
    expect(await screen.findByText("Topics page")).toBeInTheDocument();
    expect(sheet()).toHaveClass("page-sheet", "rounded-panel");
    expect(column()).toHaveClass("px-4", "sm:px-6", "lg:px-8", "py-8");
    expect(sheet()).toContainElement(column());
    expect(column()).toContainElement(screen.getByText("Topics page"));
  });

  it("fills the sheet on /progress, outside the column", async () => {
    renderAt("/progress");
    expect(await screen.findByText("Progress page")).toBeInTheDocument();
    expect(sheet()).toContainElement(screen.getByText("Progress page"));
    expect(column()).toBeNull();
    expect(screen.getByRole("main")).toHaveClass("overflow-y-auto");
  });

  it("keeps the column on the mistake journal, a child path of /progress", async () => {
    renderAt("/progress/mistakes");
    expect(await screen.findByText("Mistakes page")).toBeInTheDocument();
    expect(column()).not.toBeNull();
  });

  it("fills the sheet on pages with parameters while their column neighbours keep the column", async () => {
    const pairs = [
      ["/topics/1", "Topic page", "/topics", "Topics page"],
      ["/lesson/5", "Lesson page", "/topics", "Topics page"],
      ["/grammar/library", "Grammar library page", "/grammar/drill/3", "Grammar drill page"],
      ["/grammar/topics/passe-compose", "Grammar topic page", "/grammar/drill/3", "Grammar drill page"],
    ];
    for (const [full, fullText, front, frontText] of pairs) {
      let view = renderAt(full);
      expect(await screen.findByText(fullText)).toBeInTheDocument();
      expect(sheet(), full).not.toBeNull();
      expect(column(), full).toBeNull();
      view.unmount();
      view = renderAt(front);
      expect(await screen.findByText(frontText)).toBeInTheDocument();
      expect(column(), front).toContainElement(screen.getByText(frontText));
      view.unmount();
    }
  });

  it("puts the news article on the sky, outside the column, while /news keeps the column", async () => {
    let view = renderAt("/news/7");
    expect(await screen.findByText("News article page")).toBeInTheDocument();
    expect(sheet()).toBeNull();
    expect(column()).toBeNull();
    view.unmount();
    view = renderAt("/news");
    expect(await screen.findByText("News page")).toBeInTheDocument();
    expect(column()).toContainElement(screen.getByText("News page"));
    view.unmount();
  });

  it("puts Settings, the Settings pilot, on the sky, outside the column, at /settings and each section", async () => {
    for (const path of ["/settings", "/settings/memory"]) {
      const view = renderAt(path);
      expect(await screen.findByText("Settings page"), path).toBeInTheDocument();
      expect(sheet(), path).toBeNull();
      expect(column(), path).toBeNull();
      view.unmount();
    }
  });

  it("puts Grammar, the Library pilot, on the sky, outside the column", async () => {
    renderAt("/grammar");
    expect(await screen.findByText("Grammar hub page")).toBeInTheDocument();
    expect(sheet()).toBeNull();
    expect(column()).toBeNull();
  });

  it("non-redesigned pages sit on the glass sheet: /progress does, /today does not", async () => {
    let view = renderAt("/progress");
    expect(await screen.findByText("Progress page")).toBeInTheDocument();
    expect(sheet()).toContainElement(screen.getByText("Progress page"));
    view.unmount();
    view = renderAt("/today");
    expect(await screen.findByText("Today page")).toBeInTheDocument();
    expect(sheet()).toBeNull();
    view.unmount();
  });

  it("opens the four hubs on the sky, each titled with its place", async () => {
    for (const [path, name] of [["/practice", "Practice"], ["/read", "Read"], ["/ask", "Ask"], ["/you", "You"]]) {
      const view = renderAt(path);
      expect(await screen.findByRole("heading", { level: 1, name }), path).toBeInTheDocument();
      expect(sheet(), path).toBeNull();
      view.unmount();
    }
  });

  it("fills the sheet on the dictionary, outside the column", async () => {
    renderAt("/dictionary?word=bonjour");
    expect(await screen.findByText("Dictionary page")).toBeInTheDocument();
    expect(sheet()).not.toBeNull();
    expect(column()).toBeNull();
  });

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

  it("no route imports the Dashboard: its page is gone", () => {
    const here = resolve(__dirname, "..");
    expect(existsSync(resolve(here, "pages/Dashboard.jsx"))).toBe(false);
    expect(readFileSync(resolve(here, "App.jsx"), "utf8")).not.toMatch(/pages\/Dashboard/);
    expect(readFileSync(resolve(here, "components/ModeLanding.jsx"), "utf8")).not.toMatch(/Dashboard/);
  });

  it("matches without case, as the router does: /Progress is still on the sheet, /Practice on the sky", async () => {
    let view = renderAt("/Progress");
    expect(await screen.findByText("Progress page")).toBeInTheDocument();
    expect(sheet()).not.toBeNull();
    view.unmount();
    view = renderAt("/Practice");
    expect(await screen.findByRole("heading", { level: 1, name: "Practice" })).toBeInTheDocument();
    expect(sheet()).toBeNull();
  });

  it("ignores a trailing slash", async () => {
    const { unmount } = renderAt("/progress/");
    expect(await screen.findByText("Progress page")).toBeInTheDocument();
    expect(column()).toBeNull();
    unmount();
    renderAt("/topics/");
    expect(await screen.findByText("Topics page")).toBeInTheDocument();
    expect(column()).not.toBeNull();
  });

  it("has one main landmark on a sheet page and on a hub", async () => {
    const { unmount } = renderAt("/progress");
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(screen.getByRole("main")).toHaveAttribute("id", "main-content");
    unmount();
    renderAt("/read");
    expect(screen.getAllByRole("main")).toHaveLength(1);
  });

  it("puts the Assistant on the sky, filling the height with its own region", async () => {
    renderAt("/assistant");
    expect(await screen.findByText("Assistant page")).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveClass("overflow-hidden");
    expect(sheet()).toBeNull();
    expect(column()).toBeNull();
    expect(screen.getByText("Assistant page")).toHaveClass("flex", "min-h-0", "flex-1", "flex-col");
  });
});

describe("App routes: landing", () => {
  beforeEach(() => {
    window.matchMedia = vi.fn((query) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
  });

  it("landing: general and exam to /today, agentic to /assistant", async () => {
    for (const [mode, text] of [["general", "Today page"], ["exam", "Today page"], ["agentic", "Assistant page"]]) {
      authValue.user.mode = mode;
      const view = renderAt("/");
      expect(await screen.findByText(text), mode).toBeInTheDocument();
      view.unmount();
    }
    authValue.user.mode = "general";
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
});
