import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";

const api = vi.hoisted(() => ({ getNews: vi.fn(), generateNews: vi.fn() }));
const toast = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock("../../api/news", () => api);
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user: { target_level: "B2" } }) }));
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => toast }));

import News from "../News";

const ARTICLES = [
  { id: 7, title: "Première", summary: "Un résumé", topic: "politics", read_minutes: 3, seen: false },
  { id: 8, title: "Seconde", topic: "sports", seen: true },
];
const ok = (articles = ARTICLES) => ({ data: { articles, topics: [] } });

beforeEach(() => {
  vi.clearAllMocks();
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
    expect(screen.getByRole("link", { name: "Seconde" })).toHaveAttribute("href", "/news/8");
    expect(api.getNews).toHaveBeenCalledWith({ topic: "" });
  });

  it("sends ?topic= when a filter is chosen", async () => {
    renderPage();
    await screen.findByText("Première");
    await userEvent.click(screen.getByRole("button", { name: "Sport" }));
    await waitFor(() => expect(api.getNews).toHaveBeenLastCalledWith({ topic: "sports" }));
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

  it("toasts when generating fails", async () => {
    api.generateNews.mockRejectedValue(new Error("x"));
    renderPage();
    await screen.findByText("Première");
    await userEvent.click(screen.getByRole("button", { name: /new article/i }));
    await waitFor(() => expect(toast.showToast).toHaveBeenCalledWith(expect.stringMatching(/Could not write/), "error"));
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

  it("has the masthead as the page's h1, and moves focus to it after a successful Retry", async () => {
    api.getNews.mockRejectedValueOnce(new Error("boom"));
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Retry" }));
    await screen.findByRole("heading", { level: 2, name: "Première" });
    expect(screen.getByRole("heading", { level: 1, name: "Le Journal de Lingaru" })).toHaveFocus();
  });
});
