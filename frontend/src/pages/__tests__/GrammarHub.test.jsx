import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";

const api = vi.hoisted(() => ({ getGrammarHub: vi.fn(), getGrammarTopics: vi.fn() }));
const auth = vi.hoisted(() => ({ user: { target_language: "fr" } }));
vi.mock("../../api/grammar", () => ({ getGrammarHub: api.getGrammarHub, getGrammarTopics: api.getGrammarTopics }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));

import { shellRoute } from "../../test/routeTable";
import GrammarHub from "../GrammarHub";

const HUB = {
  categories: [
    { id: 1, name: "Tenses", slug: "tenses", icon: "EMOJI-ONE", topic_count: 9, mastered_count: 4, avg_mastery: 40 },
    { id: 2, name: "Pronouns", slug: "pronouns", icon: "EMOJI-TWO", topic_count: 3, mastered_count: 3, avg_mastery: 100 },
  ],
  recommended_topic: {
    id: 7, slug: "passe-compose", title: "Le passé composé", status: "learning", mastery: 45.4,
    category_slug: "tenses", category_name: "Tenses",
  },
  total_topics: 12,
  total_mastered: 7,
  due_for_review: 2,
};

const topic = (id, slug, title, category_slug, status, mastery) => ({
  id, slug, title, category_slug, category_name: category_slug, status, mastery, cefr_level: "B1",
});
const TOPICS = [
  topic(7, "passe-compose", "Le passé composé", "tenses", "learning", 45.4),
  topic(8, "imparfait", "L'imparfait", "tenses", "not_started", 0),
  topic(9, "y-et-en", "Les pronoms y et en", "pronouns", "mastered", 92),
];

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
  api.getGrammarTopics.mockResolvedValue({ data: structuredClone(TOPICS) });
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("GrammarHub", () => {
  it("is declared on the sky in App.jsx", () => {
    expect(shellRoute("grammar")).toEqual({ element: "<Surface sky><GrammarHub /></Surface>", inGroup: false });
  });

  it("is a library in Practice: the eyebrow, the title and the learner's totals, on the sky", async () => {
    renderPage();
    const title = await screen.findByRole("heading", { level: 1, name: "Grammar Booster" });
    const header = title.closest("header");
    expect(within(header).getByText("Practice")).toHaveClass("text-fg");
    expect(await within(header).findByText("7 of 12 topics mastered")).toHaveClass("text-fg");
    expect(header.innerHTML).not.toMatch(/text-fg-[23]/);
  });

  it("marks the topic titles as French, in the continue card and the tiles", async () => {
    renderPage();
    await screen.findByText("L'imparfait");
    const titles = [...screen.getAllByText("Le passé composé"), screen.getByText("L'imparfait")];
    expect(titles).toHaveLength(3);
    for (const title of titles) expect(title).toHaveAttribute("lang", "fr");
  });

  it.each([
    ["not_started", "Recommended for you"],
    ["learning", "Continue with"],
    ["practiced", "Continue with"],
    ["mastered", "Refresh today"],
  ])("the recommended topic is the continue card, a %s one labelled %s as today", async (status, caption) => {
    api.getGrammarHub.mockResolvedValue({
      data: { ...HUB, recommended_topic: { ...HUB.recommended_topic, status } },
    });
    renderPage();
    const line = status === "not_started" ? "Not started" : "45% mastered";
    const card = await screen.findByRole("link", { name: `${caption} Le passé composé ${line}` });
    expect(card).toHaveAttribute("href", "/grammar/topics/passe-compose");
    const bar = within(card).queryByRole("progressbar");
    if (status === "not_started") expect(bar).toBeNull();
    else expect(bar).toHaveAttribute("aria-valuenow", "45");
  });

  it("topics, mastered and due become the stat card and tiles with mastery", async () => {
    renderPage();
    const due = await screen.findByRole("term");
    expect(due).toHaveTextContent("Due to review");
    expect(within(due.closest(".glass")).getByRole("definition")).toHaveTextContent("2 topics");
    expect(within(due.closest(".glass")).queryByRole("link")).toBeNull();

    const grid = screen.getByRole("list", { name: "Grammar topics" });
    const tiles = within(grid).getAllByRole("link");
    expect(tiles).toHaveLength(3);
    expect(tiles[0]).toHaveAccessibleName("Le passé composé Learning");
    expect(tiles[0]).toHaveAttribute("href", "/grammar/topics/passe-compose");
    expect(within(tiles[0]).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "45");
    expect(tiles[1]).toHaveAccessibleName("L'imparfait New");
    expect(within(tiles[1]).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
    expect(tiles[2]).toHaveAccessibleName("Les pronoms y et en Mastered");
    expect(within(tiles[2]).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "92");
    // One call for the topics of every category: the chips filter them here.
    expect(api.getGrammarTopics).toHaveBeenCalledTimes(1);
    expect(api.getGrammarTopics).toHaveBeenCalledWith();
  });

  it("shows no continue card and no stat card when there is nothing to continue", async () => {
    api.getGrammarHub.mockResolvedValue({ data: { ...HUB, recommended_topic: null } });
    renderPage();
    await screen.findByRole("list", { name: "Grammar topics" });
    expect(screen.queryByRole("term")).toBeNull();
    expect(screen.queryByRole("link", { name: /^(Continue with|Recommended for you|Refresh today)/ })).toBeNull();
    expect(screen.getByText("7 of 12 topics mastered")).toBeInTheDocument();
  });

  it("categories become chips that filter the tiles, and the library link follows the chosen one", async () => {
    renderPage();
    const chips = await screen.findByRole("group", { name: "Grammar categories" });
    const buttons = within(chips).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["All", "Tenses4/9", "Pronouns3/3"]);
    // Each category keeps its "N of M mastered", in words for a screen reader.
    expect(buttons[1]).toHaveAccessibleName("Tenses, 4 of 9 mastered");
    expect(buttons[2]).toHaveAccessibleName("Pronouns, 3 of 3 mastered");
    expect(buttons[0]).toHaveAccessibleName("All");
    expect(buttons[0]).toHaveAttribute("aria-pressed", "true");
    expect(chips).not.toHaveTextContent("EMOJI");
    expect(screen.getByRole("link", { name: "Browse all topics" })).toHaveAttribute("href", "/grammar/library");

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Pronouns, 3 of 3 mastered" }));
    expect(screen.getByRole("button", { name: "Pronouns, 3 of 3 mastered" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "false");
    const grid = screen.getByRole("list", { name: "Grammar topics" });
    expect(within(grid).getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual(["/grammar/topics/y-et-en"]);
    expect(screen.getByRole("link", { name: "Browse Pronouns in the library" })).toHaveAttribute(
      "href",
      "/grammar/library?category=pronouns",
    );

    await user.click(screen.getByRole("button", { name: "All" }));
    expect(within(screen.getByRole("list", { name: "Grammar topics" })).getAllByRole("link")).toHaveLength(3);
  });

  it("a category with no topics shows the calm empty line, not an empty list", async () => {
    api.getGrammarHub.mockResolvedValue({
      data: {
        ...HUB,
        categories: [...HUB.categories, { id: 3, name: "Moods", slug: "moods", topic_count: 0, mastered_count: 0 }],
      },
    });
    renderPage();
    await userEvent.setup().click(await screen.findByRole("button", { name: "Moods, 0 of 0 mastered" }));
    expect(screen.queryByRole("list", { name: "Grammar topics" })).toBeNull();
    expect(screen.getByText("No topics match these filters. Try a different combination.")).toBeInTheDocument();
  });

  it("says so when there are no categories, with no chips and no tiles", async () => {
    api.getGrammarHub.mockResolvedValue({ data: { ...HUB, categories: [] } });
    api.getGrammarTopics.mockResolvedValue({ data: [] });
    renderPage();
    expect(await screen.findByText("No grammar content yet. Check back soon.")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Grammar categories" })).toBeNull();
    expect(screen.queryByRole("list", { name: "Grammar topics" })).toBeNull();
    expect(screen.getByRole("link", { name: "Browse all topics" })).toHaveAttribute("href", "/grammar/library");
  });

  it("keeps the coming-soon treatment for learners of English and shows no chips or tiles", async () => {
    auth.user = { target_language: "en" };
    renderPage();
    expect(await screen.findByText("Coming soon")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Grammar categories" })).toBeNull();
    expect(screen.queryByRole("list", { name: "Grammar topics" })).toBeNull();
    expect(api.getGrammarTopics).not.toHaveBeenCalled();
  });

  it("shows a calm loading line while the hub loads, keeping the totals line's room", async () => {
    api.getGrammarHub.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByRole("status")).toHaveTextContent("Loading grammar topics");
    const title = screen.getByRole("heading", { level: 1, name: "Grammar Booster" });
    expect(title.nextElementSibling).toHaveAttribute("aria-hidden", "true");
    expect(title.nextElementSibling.textContent).toBe("\u00a0");
  });

  it("shows a message and Retry when the hub fails, then loads on retry", async () => {
    api.getGrammarHub.mockRejectedValueOnce(new Error("boom"));
    renderPage();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We could not load the grammar topics.");
    // The shared state piece on the sky: its own glass, the error colour.
    expect(alert).toHaveClass("text-err");
    expect(alert.closest("[data-page-state='error']")).toHaveClass("glass");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("list", { name: "Grammar topics" })).toBeInTheDocument();
    expect(api.getGrammarHub).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.getByRole("heading", { level: 1, name: "Grammar Booster" })).toHaveFocus(), { timeout: 3000 });
  });

  it("when only the topics fail, keeps the totals and cards and offers Retry in place of the tiles", async () => {
    api.getGrammarTopics.mockRejectedValueOnce(new Error("boom"));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not load the topics.");
    expect(screen.getByText("7 of 12 topics mastered")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Continue with Le passé composé 45% mastered" })).toBeInTheDocument();
    expect(screen.getByRole("term")).toHaveTextContent("Due to review");
    expect(screen.queryByRole("group", { name: "Grammar categories" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    const grid = await screen.findByRole("list", { name: "Grammar topics" });
    expect(grid.parentElement).toHaveFocus();
    expect(api.getGrammarTopics).toHaveBeenCalledTimes(2);
    expect(api.getGrammarHub).toHaveBeenCalledTimes(1);
  });

  it("shows the tiles' loading line while the topics load after the hub", async () => {
    api.getGrammarTopics.mockReturnValue(new Promise(() => {}));
    renderPage();
    // The hub first (its own loading line is gone), then the tiles' line.
    expect(await screen.findByText("7 of 12 topics mastered")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Loading topics");
  });

  it("reads in French with tu, the same keys, and no em-dash", async () => {
    const keys = (o) => Object.keys(o).sort();
    expect(keys(fr.grammar)).toEqual(keys(en.grammar));
    const dash = String.fromCodePoint(0x2014);
    for (const key of [
      "masteredLine_one", "masteredLine_other", "categoriesLabel", "topicsLabel", "browseCategory",
      "categoryMastered_one", "categoryMastered_other",
    ]) {
      expect(fr.grammar[key], key).toBeTruthy();
      expect(fr.grammar[key]).not.toContain(dash);
      expect(en.grammar[key]).not.toContain(dash);
    }
    await i18n.changeLanguage("fr");
    renderPage();
    expect(await screen.findByText("7 sujets maîtrisés sur 12")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Catégories de grammaire" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tenses, 4 sur 9 maîtrisés" })).toHaveTextContent("Tenses4/9");
    expect(screen.getByRole("list", { name: "Sujets de grammaire" })).toBeInTheDocument();
  });
});
