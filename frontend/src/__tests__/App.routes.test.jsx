import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/*
 * The app's real route table (App.jsx), rendered at a path: whether a page is
 * a sheet (edge to edge) or keeps the centred column is decided by where its
 * route is declared. The providers and the pages that render here are
 * stand-ins, so the test reads the table and the shell, not the pages.
 */

const { passthrough, page } = vi.hoisted(() => ({
  passthrough: ({ children }) => children,
  page: (name) => ({ default: () => name + " page" }),
}));
vi.mock("../contexts/AuthContext", () => ({
  AuthProvider: passthrough,
  useAuth: () => ({
    user: { username: "ada", mode: "general", target_language: "en" },
    loading: false,
    logout: vi.fn(),
  }),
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
vi.mock("../pages/dictionary", () => page("Dictionary"));
vi.mock("../pages/Assistant", () => page("Assistant"));
vi.mock("../pages/NewsArticle", () => page("News article"));
vi.mock("../pages/News", () => page("News"));

import App from "../App";

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

const column = () => screen.getByRole("main").querySelector(".max-w-7xl");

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

describe("App routes: the column or the sheet", () => {
  beforeEach(() => {
    window.matchMedia = vi.fn((query) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
  });

  it("fills the content area edge to edge on /progress and keeps the column on /topics", async () => {
    const { unmount } = renderAt("/progress");
    expect(await screen.findByText("Progress page")).toBeInTheDocument();
    expect(column()).toBeNull();
    expect(screen.getByRole("main")).toHaveClass("overflow-y-auto");
    unmount();
    renderAt("/topics");
    expect(await screen.findByText("Topics page")).toBeInTheDocument();
    expect(column()).not.toBeNull();
    expect(column()).toHaveClass("mx-auto", "px-4", "sm:px-6", "lg:px-8", "py-8");
    expect(column()).toContainElement(screen.getByText("Topics page"));
  });

  it("keeps the column on the mistake journal, a child path of /progress", async () => {
    renderAt("/progress/mistakes");
    expect(await screen.findByText("Mistakes page")).toBeInTheDocument();
    expect(column()).not.toBeNull();
  });

  it("fills the content area on a topic page, a route with a parameter, while /topics keeps the column", async () => {
    const { unmount } = renderAt("/topics/1");
    expect(await screen.findByText("Topic page")).toBeInTheDocument();
    expect(column()).toBeNull();
    expect(screen.getByRole("main")).toHaveClass("overflow-y-auto");
    unmount();
    renderAt("/topics");
    expect(column()).not.toBeNull();
  });

  it("fills the content area on a lesson page while /topics keeps the column", async () => {
    const { unmount } = renderAt("/lesson/5");
    expect(await screen.findByText("Lesson page")).toBeInTheDocument();
    expect(column()).toBeNull();
    expect(screen.getByRole("main")).toHaveClass("overflow-y-auto");
    unmount();
    renderAt("/topics");
    expect(column()).not.toBeNull();
  });

  it("fills the content area on the grammar library while the grammar hub keeps the column", async () => {
    const { unmount } = renderAt("/grammar/library");
    expect(await screen.findByText("Grammar library page")).toBeInTheDocument();
    expect(column()).toBeNull();
    expect(screen.getByRole("main")).toHaveClass("overflow-y-auto");
    unmount();
    renderAt("/grammar");
    expect(await screen.findByText("Grammar hub page")).toBeInTheDocument();
    expect(column()).toContainElement(screen.getByText("Grammar hub page"));
  });

  it("fills the content area on a grammar topic while the grammar hub keeps the column", async () => {
    const { unmount } = renderAt("/grammar/topics/passe-compose");
    expect(await screen.findByText("Grammar topic page")).toBeInTheDocument();
    expect(column()).toBeNull();
    expect(screen.getByRole("main")).toHaveClass("overflow-y-auto");
    unmount();
    renderAt("/grammar");
    expect(column()).not.toBeNull();
  });

  it("fills the content area on the dictionary while the grammar hub keeps the column", async () => {
    const { unmount } = renderAt("/dictionary?word=bonjour");
    expect(await screen.findByText("Dictionary page")).toBeInTheDocument();
    expect(column()).toBeNull();
    expect(screen.getByRole("main")).toHaveClass("overflow-y-auto");
    unmount();
    renderAt("/grammar");
    expect(column()).not.toBeNull();
  });

  it("fills the content area on a news article while the news front page keeps the column", async () => {
    const { unmount } = renderAt("/news/7");
    expect(await screen.findByText("News article page")).toBeInTheDocument();
    expect(column()).toBeNull();
    expect(screen.getByRole("main")).toHaveClass("overflow-y-auto");
    unmount();
    renderAt("/news");
    expect(await screen.findByText("News page")).toBeInTheDocument();
    expect(column()).not.toBeNull();
  });

  it("matches without case, as the router does: /Progress is still a sheet", async () => {
    renderAt("/Progress");
    expect(await screen.findByText("Progress page")).toBeInTheDocument();
    expect(column()).toBeNull();
  });

  it("ignores a trailing slash", async () => {
    const { unmount } = renderAt("/progress/");
    expect(await screen.findByText("Progress page")).toBeInTheDocument();
    expect(column()).toBeNull();
    unmount();
    renderAt("/topics/");
    expect(column()).not.toBeNull();
  });

  it("has one main landmark on a sheet page and on a column page", async () => {
    const { unmount } = renderAt("/progress");
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(screen.getByRole("main")).toHaveAttribute("id", "main-content");
    unmount();
    renderAt("/topics");
    expect(screen.getAllByRole("main")).toHaveLength(1);
  });

  it("keeps the Assistant's own edge-to-edge region without the column", async () => {
    renderAt("/assistant");
    expect(await screen.findByText("Assistant page")).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveClass("overflow-hidden");
    expect(column()).toBeNull();
  });
});
