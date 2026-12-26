import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation } from "react-router-dom";
import i18n from "../../i18n";
import { shellRoute } from "../../test/routeTable";

const api = vi.hoisted(() => ({ getGrammarTopics: vi.fn() }));
vi.mock("../../api/grammar", () => ({ getGrammarTopics: api.getGrammarTopics }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user: { target_language: "fr" } }) }));

import GrammarLibrary from "../GrammarLibrary";

const topic = (id, extra) => ({
  id,
  slug: `topic-${id}`,
  title: `Sujet ${id}`,
  cefr_level: "A1",
  category_slug: "tenses",
  category_name: "Tenses",
  category_icon: "EMOJI",
  mastery: 0,
  status: "not_started",
  ...extra,
});

const TOPICS = [
  topic(1, { status: "mastered", mastery: 100 }),
  topic(2, { status: "learning", mastery: 40, cefr_level: "B1" }),
  topic(3, { category_slug: "pronouns", category_name: "Pronouns" }),
];

function Probe() {
  const location = useLocation();
  return <p>at {location.pathname + location.search}</p>;
}

const renderPage = (url = "/grammar/library") =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <GrammarLibrary />
      <Probe />
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  api.getGrammarTopics.mockResolvedValue({ data: structuredClone(TOPICS) });
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("GrammarLibrary", () => {
  it("marks the titles and the categories with the language being learned", async () => {
    renderPage();
    expect(await screen.findByText("Sujet 1")).toHaveAttribute("lang", "fr");
    expect(screen.getByRole("button", { name: "Pronouns" })).toHaveAttribute("lang", "fr");
    expect(screen.getByRole("button", { name: "All categories" })).not.toHaveAttribute("lang");
  });

  it("is a library on the sky", () => {
    expect(shellRoute("grammar/library")).toEqual({
      element: "<Surface sky><GrammarLibrary /></Surface>",
      inGroup: false,
    });
  });

  it("lists the topics as links with the level, and the mastery as a mark or a percentage", async () => {
    renderPage();
    const list = await screen.findByRole("list", { name: "Grammar topics" });
    const rows = within(list).getAllByRole("link");
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveAttribute("href", "/grammar/topics/topic-1");
    expect(rows[0]).toHaveTextContent("Sujet 1");
    expect(rows[0]).toHaveTextContent("A1");
    expect(rows[0]).toHaveTextContent("Mastered");
    expect(rows[1]).toHaveTextContent("B1");
    expect(rows[1]).toHaveTextContent("40%");
    expect(within(rows[1]).getByRole("progressbar", { name: "Sujet 2" })).toHaveAttribute("aria-valuenow", "40");
    expect(rows[2]).not.toHaveTextContent("%");
    expect(list).not.toHaveTextContent("EMOJI");
  });

  it("a topic begun at 0% reads its status word, not New", async () => {
    api.getGrammarTopics.mockResolvedValue({
      data: [topic(4, { status: "learning", mastery: 0.2 }), topic(5, { status: "practiced", mastery: 0 })],
    });
    renderPage();
    const list = await screen.findByRole("list", { name: "Grammar topics" });
    const rows = within(list).getAllByRole("link");
    expect(rows[0]).toHaveTextContent("A1 · Learning");
    expect(rows[1]).toHaveTextContent("A1 · Practised");
    expect(list).not.toHaveTextContent("New");
  });

  it("sends the category and level from the address to the API", async () => {
    renderPage("/grammar/library?category=tenses&level=B1");
    await screen.findByRole("list", { name: "Grammar topics" });
    expect(api.getGrammarTopics).toHaveBeenCalledWith({ category: "tenses", level: "B1" });
  });

  it("sends a chosen level and category to the API, and keeps the other categories to choose", async () => {
    renderPage();
    await screen.findByRole("list", { name: "Grammar topics" });
    const levels = screen.getByRole("group", { name: "Level" });
    expect(within(levels).getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(within(levels).getByRole("button", { name: "B1" }));
    expect(api.getGrammarTopics).toHaveBeenLastCalledWith({ category: undefined, level: "B1" });
    expect(within(levels).getByRole("button", { name: "B1" })).toHaveAttribute("aria-pressed", "true");
    api.getGrammarTopics.mockResolvedValue({ data: [TOPICS[1]] });
    await userEvent.click(
      within(screen.getByRole("group", { name: "Category" })).getByRole("button", { name: "Pronouns" }),
    );
    expect(api.getGrammarTopics).toHaveBeenLastCalledWith({ category: "pronouns", level: "B1" });
    await screen.findByRole("list", { name: "Grammar topics" });
    const categories = screen.getByRole("group", { name: "Category" });
    expect(within(categories).getByRole("button", { name: "Tenses" })).toBeInTheDocument();
    expect(within(categories).getByRole("button", { name: "Pronouns" })).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps the category and level in the address", async () => {
    renderPage();
    await screen.findByRole("list", { name: "Grammar topics" });
    // URLSearchParams keeps the order the parameters were added: Pronouns first, then B1.
    await userEvent.click(
      within(screen.getByRole("group", { name: "Category" })).getByRole("button", { name: "Pronouns" }),
    );
    await screen.findByRole("list", { name: "Grammar topics" });
    await userEvent.click(within(screen.getByRole("group", { name: "Level" })).getByRole("button", { name: "B1" }));
    await screen.findByRole("list", { name: "Grammar topics" });
    expect(screen.getByText("at /grammar/library?category=pronouns&level=B1")).toBeInTheDocument();
    await userEvent.click(within(screen.getByRole("group", { name: "Level" })).getByRole("button", { name: "All" }));
    await screen.findByRole("list", { name: "Grammar topics" });
    expect(screen.getByText("at /grammar/library?category=pronouns")).toBeInTheDocument();
  });

  it("filters by mastery in the browser without another request", async () => {
    renderPage();
    await screen.findByRole("list", { name: "Grammar topics" });
    const calls = api.getGrammarTopics.mock.calls.length;
    const status = screen.getByRole("group", { name: "Mastery" });
    await userEvent.click(within(status).getByRole("button", { name: "Learning" }));
    const rows = within(screen.getByRole("list", { name: "Grammar topics" })).getAllByRole("link");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("Sujet 2");
    expect(api.getGrammarTopics).toHaveBeenCalledTimes(calls);
  });

  it("says so in one sentence when nothing matches", async () => {
    renderPage();
    await screen.findByRole("list", { name: "Grammar topics" });
    const status = screen.getByRole("group", { name: "Mastery" });
    await userEvent.click(within(status).getByRole("button", { name: "Practised" }));
    expect(screen.getByText("No topics match these filters. Try a different combination.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Grammar topics" })).toBeNull();
  });

  it("links back to the hub", async () => {
    renderPage();
    expect(await screen.findByRole("link", { name: "Grammar Booster" })).toHaveAttribute("href", "/grammar");
    expect(screen.getByRole("heading", { level: 1, name: "All grammar topics" })).toBeInTheDocument();
  });

  it("shows a message and Retry when the list fails", async () => {
    api.getGrammarTopics.mockRejectedValueOnce(new Error("boom"));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not load the topics.");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("list", { name: "Grammar topics" })).toBeInTheDocument();
  });

  it("after a Retry that works, focus is on the title", async () => {
    api.getGrammarTopics.mockRejectedValueOnce(new Error("boom"));
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Retry" }));
    const title = await screen.findByRole("heading", { level: 1, name: "All grammar topics" });
    await waitFor(() => expect(title).toHaveFocus());
  });
});
