import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import { shellRoute } from "../../test/routeTable";

const api = vi.hoisted(() => ({ getNews: vi.fn(), generateNews: vi.fn() }));
const toast = vi.hoisted(() => ({ showToast: vi.fn() }));
const auth = vi.hoisted(() => ({ user: { target_level: "B2" } }));
vi.mock("../../api/news", () => api);
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => toast }));

import News from "../News";

const ARTICLES = [
  { id: 7, title: "Première", summary: "Un résumé", topic: "politics", read_minutes: 3, seen: false },
  { id: 8, title: "Seconde", topic: "sports", seen: true },
];
const ok = (articles = ARTICLES) => ({ data: { count: articles.length, next: null, previous: null, results: articles, topics: [] } });

beforeEach(() => {
  vi.clearAllMocks();
  auth.user = { target_level: "B2" };
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 30, 12));
  api.getNews.mockResolvedValue(ok());
});
afterEach(async () => {
  vi.useRealTimers();
  await i18n.changeLanguage("en");
});

const renderPage = () => render(<MemoryRouter><News /></MemoryRouter>);

describe("News front page", () => {
  it("shows the masthead, the date and the articles in API order", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { level: 2, name: "Première" })).toBeInTheDocument();
    expect(screen.getByText("Le Journal de Lingaru")).toBeInTheDocument();
    expect(screen.getByText(/lundi 30 novembre 2026/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Seconde (read)" })).toHaveAttribute("href", "/news/8");
    expect(api.getNews).toHaveBeenCalledWith({ topic: "" });
  });

  it("sends ?topic= when a filter is chosen", async () => {
    renderPage();
    await screen.findByText("Première");
    await userEvent.click(screen.getByRole("button", { name: "Sport" }));
    await waitFor(() => expect(api.getNews).toHaveBeenLastCalledWith({ topic: "sports" }));
  });

  it("shows loading on a new topic, clears an old failure, and keeps the list on the same chip", async () => {
    api.getNews.mockRejectedValueOnce(new Error("x"));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not load the news/i);
    let answer;
    api.getNews.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
    await userEvent.click(screen.getByRole("button", { name: "Sport" }));
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toBeInTheDocument();
    answer(ok());
    expect(await screen.findByText("Première")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Sport" }));
    expect(screen.getByText("Première")).toBeInTheDocument();
    expect(api.getNews).toHaveBeenCalledTimes(2);
  });

  it("generates for the current topic, then reloads", async () => {
    api.generateNews.mockResolvedValue({ data: { generated: 1 } });
    renderPage();
    await screen.findByText("Première");
    await userEvent.click(screen.getByRole("button", { name: "Culture" }));
    await waitFor(() => expect(api.getNews).toHaveBeenLastCalledWith({ topic: "culture" }));
    await userEvent.click(screen.getByRole("button", { name: /new article/i }));
    expect(api.generateNews).toHaveBeenCalledWith("culture");
    await waitFor(() => expect(toast.showToast).toHaveBeenCalledWith("New article ready.", "success"));
    await waitFor(() => expect(api.getNews).toHaveBeenCalledTimes(3));
  });

  it("says the sources have nothing new on a 503", async () => {
    api.generateNews.mockRejectedValue({ response: { status: 503 } });
    renderPage();
    await screen.findByText("Première");
    await userEvent.click(screen.getByRole("button", { name: /new article/i }));
    await waitFor(() => expect(toast.showToast).toHaveBeenCalledWith(expect.stringMatching(/No new articles from the sources/), "error"));
  });

  it.each([
    ["a network error", new Error("x")],
    ["a server error", { response: { status: 500 } }],
  ])("toasts a generic message on %s", async (_label, error) => {
    api.generateNews.mockRejectedValue(error);
    renderPage();
    await screen.findByText("Première");
    await userEvent.click(screen.getByRole("button", { name: /new article/i }));
    await waitFor(() => expect(toast.showToast).toHaveBeenCalledWith(expect.stringMatching(/Something went wrong/), "error"));
    expect(toast.showToast).not.toHaveBeenCalledWith(expect.stringMatching(/No new articles/), "error");
  });

  it("says so when there are no articles", async () => {
    api.getNews.mockResolvedValue(ok([]));
    renderPage();
    expect(await screen.findByText(/No articles for this topic/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /new article/i })).toBeInTheDocument();
  });

  it("shows a message and Retry when the list fails", async () => {
    api.getNews.mockRejectedValueOnce(new Error("x"));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not load the news/i);
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Première")).toBeInTheDocument();
  });

  it("ignores a slower earlier answer after the topic changed", async () => {
    let resolveFirst;
    api.getNews
      .mockImplementationOnce(() => new Promise((r) => { resolveFirst = r; }))
      .mockResolvedValueOnce(ok([{ id: 9, title: "Du sport", topic: "sports", seen: false }]));
    renderPage();
    await userEvent.click(screen.getByRole("button", { name: "Sport" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Du sport" })).toBeInTheDocument();
    resolveFirst(ok());
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Première")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Du sport" })).toBeInTheDocument();
  });

  it("has News as the page's h1 and moves focus to it after a successful Retry", async () => {
    api.getNews.mockRejectedValueOnce(new Error("boom"));
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Retry" }));
    await screen.findByRole("heading", { level: 2, name: "Première" });
    expect(screen.getByRole("heading", { level: 1, name: "News" })).toHaveFocus();
  });

  it("sits on the sky as a Library page", async () => {
    expect(shellRoute("news")).toEqual({ element: "<Surface sky><News /></Surface>", inGroup: false });
    const { container } = renderPage();
    await screen.findByText("Première");
    expect(container.firstChild).toHaveClass("max-w-6xl");
  });

  it("has the Library header: Read, News, the level, and the French topic chips", async () => {
    renderPage();
    await screen.findByText("Première");
    const header = screen.getByRole("heading", { level: 1, name: "News" }).closest("header");
    expect(within(header).getByText("Read")).toBeInTheDocument();
    expect(within(header).getByText("Level B2")).toBeInTheDocument();
    const group = within(header).getByRole("group", { name: "Topics" });
    const chips = within(group).getAllByRole("button");
    expect(chips).toHaveLength(10);
    expect(chips[0]).toHaveTextContent(/^Tous$/);
    for (const chip of chips) expect(chip).toHaveAttribute("lang", "fr");
    expect(group.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(chips[0]).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(within(group).getByRole("button", { name: "Monde" }));
    await waitFor(() => expect(api.getNews).toHaveBeenLastCalledWith({ topic: "world" }));
    expect(within(group).getByRole("button", { name: "Monde" })).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps the header's line room while the learner's level is not known", async () => {
    auth.user = {};
    renderPage();
    await screen.findByText("Première");
    const header = screen.getByRole("heading", { level: 1, name: "News" }).closest("header");
    const line = header.querySelector("h1 + p");
    expect(line).not.toBeNull();
    expect(line).toHaveAttribute("aria-hidden", "true");
    expect(within(header).queryByText(/^Level/)).not.toBeInTheDocument();
  });

  it("keeps the masthead and the date inside the newsprint page", async () => {
    const { container } = renderPage();
    await screen.findByText("Première");
    const page = container.querySelector("[data-front-page]");
    expect(page).not.toBeNull();
    const masthead = within(page).getByText("Le Journal de Lingaru");
    expect(masthead.tagName).toBe("P");
    expect(masthead).toHaveAttribute("lang", "fr");
    expect(within(page).getByText(/lundi 30 novembre 2026/)).toHaveAttribute("lang", "fr");
    expect(within(page).getByRole("button", { name: /new article/i })).toBeInTheDocument();
    expect(within(page).getByRole("heading", { level: 2, name: "Première" })).toBeInTheDocument();
    // The level is said once, in the header.
    expect(screen.getAllByText(/B2/)).toHaveLength(1);
  });

  it("shows its loading, error and empty states inside the newsprint page", async () => {
    let fail;
    api.getNews.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    const { container } = renderPage();
    const page = () => container.querySelector("[data-front-page]");
    expect(within(page()).getByRole("status")).toHaveTextContent("Loading the news…");
    fail(new Error("x"));
    const alert = await within(page()).findByRole("alert");
    expect(alert.closest("[data-page-state]")).toHaveAttribute("data-page-state", "error");
    expect(alert).toHaveClass("text-err");
    api.getNews.mockResolvedValueOnce(ok([]));
    await userEvent.click(within(page()).getByRole("button", { name: "Retry" }));
    const empty = await within(page()).findByText(/No articles for this topic/);
    expect(empty.closest("[data-page-state]")).toHaveAttribute("data-page-state", "empty");
  });
});
