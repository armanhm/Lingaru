import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";

const api = vi.hoisted(() => ({ getGrammarHub: vi.fn() }));
const auth = vi.hoisted(() => ({ user: { target_language: "fr" } }));
vi.mock("../../api/grammar", () => ({ getGrammarHub: api.getGrammarHub }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));

import GrammarHub from "../GrammarHub";

const HUB = {
  categories: [
    { id: 1, name: "Tenses", slug: "tenses", icon: "EMOJI-ONE", topic_count: 9, mastered_count: 4, avg_mastery: 40 },
    { id: 2, name: "Pronouns", slug: "pronouns", icon: "EMOJI-TWO", topic_count: 3, mastered_count: 3, avg_mastery: 100 },
  ],
  recommended_topic: { id: 7, slug: "passe-compose", title: "Le passé composé", status: "learning" },
  total_topics: 12,
  total_mastered: 7,
  due_for_review: 2,
};

const renderPage = () =>
  render(
    <MemoryRouter>
      <GrammarHub />
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  auth.user = { target_language: "fr" };
  api.getGrammarHub.mockResolvedValue({ data: structuredClone(HUB) });
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("GrammarHub", () => {
  it("shows the learner's numbers on a label", async () => {
    renderPage();
    const topics = await screen.findByText("Topics");
    const label = topics.closest("dl");
    expect(within(label).getByText("Mastered")).toBeInTheDocument();
    expect(within(label).getByText("Due to review")).toBeInTheDocument();
    expect(within(label).getByText("12")).toBeInTheDocument();
    expect(within(label).getByText("7")).toBeInTheDocument();
    expect(within(label).getByText("2")).toBeInTheDocument();
  });

  it.each([
    ["not_started", "Recommended for you"],
    ["learning", "Continue with"],
    ["practiced", "Continue with"],
    ["mastered", "Refresh today"],
  ])("captions a %s recommendation as %s and links to the topic page", async (status, caption) => {
    api.getGrammarHub.mockResolvedValue({
      data: { ...HUB, recommended_topic: { ...HUB.recommended_topic, status } },
    });
    renderPage();
    expect(await screen.findByText(caption)).toBeInTheDocument();
    expect(screen.getByText("Le passé composé")).toBeInTheDocument();
    const open = screen.getByRole("link", { name: "Open Le passé composé" });
    expect(open).toHaveAttribute("href", "/grammar/topics/passe-compose");
    expect(open).toHaveTextContent("Open");
  });

  it("shows no recommendation when there is none", async () => {
    api.getGrammarHub.mockResolvedValue({ data: { ...HUB, recommended_topic: null } });
    renderPage();
    await screen.findByText("Topics");
    expect(screen.queryByRole("link", { name: /^Open/ })).toBeNull();
  });

  it("shelves the categories as covers with the name only, the count and the progress", async () => {
    renderPage();
    const shelf = await screen.findByRole("list", { name: "Grammar categories" });
    const covers = within(shelf).getAllByRole("link");
    expect(covers).toHaveLength(2);
    expect(covers[0]).toHaveAttribute("href", "/grammar/library?category=tenses");
    expect(covers[0]).toHaveAccessibleName("Tenses, 9 topics, 4 of 9 topics mastered");
    expect(within(covers[0]).getByText("4/9")).toBeInTheDocument();
    expect(covers[1]).toHaveAccessibleName("Pronouns, 3 topics, Finished");
    expect(within(covers[1]).queryByText("3/3")).toBeNull();
    expect(shelf).not.toHaveTextContent("EMOJI");
  });

  it("links to the library", async () => {
    renderPage();
    expect(await screen.findByRole("link", { name: "Browse all topics" })).toHaveAttribute("href", "/grammar/library");
  });

  it("keeps the coming-soon treatment for learners of English and shows no shelf", async () => {
    auth.user = { target_language: "en" };
    renderPage();
    expect(await screen.findByText("Coming soon")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Grammar categories" })).toBeNull();
  });

  it("says so when there are no categories", async () => {
    api.getGrammarHub.mockResolvedValue({ data: { ...HUB, categories: [] } });
    renderPage();
    expect(await screen.findByText("No grammar content yet. Check back soon.")).toBeInTheDocument();
  });

  it("shows a message and Retry when the hub fails, then loads on retry", async () => {
    api.getGrammarHub.mockRejectedValueOnce(new Error("boom"));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not load the grammar topics.");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("list", { name: "Grammar categories" })).toBeInTheDocument();
    expect(api.getGrammarHub).toHaveBeenCalledTimes(2);
  });
});
