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
vi.mock("../contexts/ThemeContext", () => ({
  ThemeProvider: passthrough,
  useTheme: () => ({ dark: false, toggle: vi.fn() }),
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

describe("App routes: the column or the sheet", () => {
  beforeEach(() => {
    window.matchMedia = vi.fn((query) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
  });

  it("fills the content area edge to edge on /progress and keeps the column on /topics", () => {
    const { unmount } = renderAt("/progress");
    expect(screen.getByText("Progress page")).toBeInTheDocument();
    expect(column()).toBeNull();
    expect(screen.getByRole("main")).toHaveClass("overflow-y-auto");
    unmount();
    renderAt("/topics");
    expect(screen.getByText("Topics page")).toBeInTheDocument();
    expect(column()).not.toBeNull();
    expect(column()).toHaveClass("mx-auto", "px-4", "sm:px-6", "lg:px-8", "py-8");
    expect(column()).toContainElement(screen.getByText("Topics page"));
  });

  it("keeps the column on the mistake journal, a child path of /progress", () => {
    renderAt("/progress/mistakes");
    expect(screen.getByText("Mistakes page")).toBeInTheDocument();
    expect(column()).not.toBeNull();
  });

  it("fills the content area on a topic page, a route with a parameter, while /topics keeps the column", () => {
    const { unmount } = renderAt("/topics/1");
    expect(screen.getByText("Topic page")).toBeInTheDocument();
    expect(column()).toBeNull();
    expect(screen.getByRole("main")).toHaveClass("overflow-y-auto");
    unmount();
    renderAt("/topics");
    expect(column()).not.toBeNull();
  });

  it("fills the content area on a lesson page while /topics keeps the column", () => {
    const { unmount } = renderAt("/lesson/5");
    expect(screen.getByText("Lesson page")).toBeInTheDocument();
    expect(column()).toBeNull();
    expect(screen.getByRole("main")).toHaveClass("overflow-y-auto");
    unmount();
    renderAt("/topics");
    expect(column()).not.toBeNull();
  });

  it("fills the content area on the grammar library while the grammar hub keeps the column", () => {
    const { unmount } = renderAt("/grammar/library");
    expect(screen.getByText("Grammar library page")).toBeInTheDocument();
    expect(column()).toBeNull();
    expect(screen.getByRole("main")).toHaveClass("overflow-y-auto");
    unmount();
    renderAt("/grammar");
    expect(screen.getByText("Grammar hub page")).toBeInTheDocument();
    expect(column()).toContainElement(screen.getByText("Grammar hub page"));
  });

  it("fills the content area on a grammar topic while the grammar hub keeps the column", () => {
    const { unmount } = renderAt("/grammar/topics/passe-compose");
    expect(screen.getByText("Grammar topic page")).toBeInTheDocument();
    expect(column()).toBeNull();
    expect(screen.getByRole("main")).toHaveClass("overflow-y-auto");
    unmount();
    renderAt("/grammar");
    expect(column()).not.toBeNull();
  });

  it("fills the content area on the dictionary while the grammar hub keeps the column", () => {
    const { unmount } = renderAt("/dictionary?word=bonjour");
    expect(screen.getByText("Dictionary page")).toBeInTheDocument();
    expect(column()).toBeNull();
    expect(screen.getByRole("main")).toHaveClass("overflow-y-auto");
    unmount();
    renderAt("/grammar");
    expect(column()).not.toBeNull();
  });

  it("fills the content area on a news article while the news front page keeps the column", () => {
    const { unmount } = renderAt("/news/7");
    expect(screen.getByText("News article page")).toBeInTheDocument();
    expect(column()).toBeNull();
    expect(screen.getByRole("main")).toHaveClass("overflow-y-auto");
    unmount();
    renderAt("/news");
    expect(screen.getByText("News page")).toBeInTheDocument();
    expect(column()).not.toBeNull();
  });

  it("matches without case, as the router does: /Progress is still a sheet", () => {
    renderAt("/Progress");
    expect(screen.getByText("Progress page")).toBeInTheDocument();
    expect(column()).toBeNull();
  });

  it("ignores a trailing slash", () => {
    const { unmount } = renderAt("/progress/");
    expect(screen.getByText("Progress page")).toBeInTheDocument();
    expect(column()).toBeNull();
    unmount();
    renderAt("/topics/");
    expect(column()).not.toBeNull();
  });

  it("has one main landmark on a sheet page and on a column page", () => {
    const { unmount } = renderAt("/progress");
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(screen.getByRole("main")).toHaveAttribute("id", "main-content");
    unmount();
    renderAt("/topics");
    expect(screen.getAllByRole("main")).toHaveLength(1);
  });

  it("keeps the Assistant's own edge-to-edge region without the column", () => {
    renderAt("/assistant");
    expect(screen.getByText("Assistant page")).toBeInTheDocument();
    expect(screen.getByRole("main")).toHaveClass("overflow-hidden");
    expect(column()).toBeNull();
  });
});
