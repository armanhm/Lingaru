import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "../../i18n";

const h = vi.hoisted(() => ({
  getNewsArticle: vi.fn(),
  interactWithNews: vi.fn(),
  user: { target_language: "fr" },
}));
vi.mock("../../api/news", () => ({
  getNewsArticle: h.getNewsArticle,
  interactWithNews: h.interactWithNews,
}));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("../../components/AudioPlayButton", () => ({
  default: ({ text, label }) => <button type="button" data-audio={text} aria-label={label}>play</button>,
}));

import NewsArticle from "../NewsArticle";

const ARTICLE = {
  id: 7,
  title: "Le titre du jour",
  summary: "Un petit résumé",
  topic: "politics",
  level: "B1",
  read_minutes: 3,
  generated_at: "2026-11-29T12:00:00Z",
  source_name: "Le Monde",
  source_url: "https://example.org/a",
  article_fr: "Premier paragraphe.\nSecond paragraphe.",
  article_en: "First paragraph.\nSecond paragraph.",
  interacted: false,
  vocabulary: [{ french: "la voiture", english: "the car", pos: "nom", example_fr: "La voiture roule." }],
  expressions: [{ fr: "avoir le cafard", en: "to feel blue", note: "Informal." }],
  grammar_points: [{ title: "Le subjonctif", explanation: "Après il faut que.", example_fr: "Il faut que tu viennes." }],
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/news/7"]}>
      <Routes>
        <Route path="/news/:id" element={<NewsArticle />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  h.user = { target_language: "fr" };
  h.getNewsArticle.mockResolvedValue({ data: structuredClone(ARTICLE) });
  h.interactWithNews.mockResolvedValue({});
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

const audio = (text) => [...document.querySelectorAll("[data-audio]")].find((el) => el.dataset.audio === text);

describe("NewsArticle", () => {
  it("is a sheet: the paper and the date as a note, the title, reading time, level and a back link", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { level: 1, name: "Le titre du jour" })).toBeInTheDocument();
    expect(screen.getByText(/Le Journal de Lingaru/)).toBeInTheDocument();
    expect(screen.getByText(/dimanche 29 novembre 2026/)).toBeInTheDocument();
    expect(screen.getByText("3 min")).toBeInTheDocument();
    expect(screen.getByText("Un petit résumé")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to news" })).toHaveAttribute("href", "/news");
    expect(screen.getByTestId("sheet-margin")).toBeInTheDocument();
  });

  it("links to the source as an external link that says it opens the source", async () => {
    renderPage();
    const link = await screen.findByRole("link", { name: /Read the original article/ });
    expect(link).toHaveAttribute("href", "https://example.org/a");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(link).toHaveAccessibleName(/new tab/i);
    expect(screen.getByText("Le Monde")).toBeInTheDocument();
  });

  it("sets the article in French, with the translation closed in the toggle", async () => {
    renderPage();
    const first = await screen.findByText(/Premier paragraphe/);
    expect(first).toHaveAttribute("lang", "fr");
    const toggle = screen.getByText("Show the translation");
    expect(toggle.closest("details")).not.toHaveAttribute("open");
    expect(within(toggle.closest("details")).getByText(/First paragraph/)).toHaveAttribute("lang", "en");
  });

  it("swaps the order for a learner of English", async () => {
    h.user = { target_language: "en" };
    renderPage();
    const first = await screen.findByText(/First paragraph/);
    expect(first).toHaveAttribute("lang", "en");
    const toggle = screen.getByText("Show the translation");
    expect(within(toggle.closest("details")).getByText(/Premier paragraphe/)).toHaveAttribute("lang", "fr");
    expect(audio("First paragraph.\nSecond paragraph.")).toBeDefined();
  });

  it("gives the whole article a play button", async () => {
    renderPage();
    await screen.findByText(/Premier paragraphe/);
    expect(audio("Premier paragraphe.\nSecond paragraphe.")).toBeDefined();
  });

  it("keeps vocabulary, expressions and grammar points in tabs", async () => {
    renderPage();
    await screen.findByText(/Premier paragraphe/);
    expect(screen.getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Vocabulary, 1", "Expressions, 1", "Grammar, 1"]);
    expect(screen.getByText("la voiture")).toHaveAttribute("lang", "fr");
    expect(screen.getByText("the car")).toBeInTheDocument();
    expect(screen.getByText("La voiture roule.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: /Expressions/ }));
    expect(screen.getByText("avoir le cafard")).toBeInTheDocument();
    expect(screen.getByText("to feel blue")).toBeInTheDocument();
    expect(screen.getByText("Informal.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: /Grammar/ }));
    expect(screen.getByRole("heading", { level: 3, name: "Le subjonctif" })).toBeInTheDocument();
    expect(screen.getByText("Il faut que tu viennes.")).toBeInTheDocument();
  });

  it("for a learner of English, shows the French examples as quiet translations without a play button", async () => {
    h.user = { target_language: "en" };
    renderPage();
    await screen.findByText(/First paragraph/);
    const vocab = screen.getByText("La voiture roule.");
    expect(vocab).toHaveAttribute("lang", "fr");
    expect(vocab).toHaveClass("text-fg-2");
    expect(vocab).not.toHaveClass("text-accent-strong");
    expect(audio("La voiture roule.")).toBeUndefined();
    await userEvent.click(screen.getByRole("tab", { name: /Grammar/ }));
    const grammar = screen.getByText("Il faut que tu viennes.");
    expect(grammar).toHaveAttribute("lang", "fr");
    expect(grammar).toHaveClass("text-fg-2");
    expect(audio("Il faut que tu viennes.")).toBeUndefined();
  });

  it("for a learner of French, keeps the example as the lead sentence with its play button", async () => {
    renderPage();
    const vocab = await screen.findByText("La voiture roule.");
    expect(vocab).toHaveClass("text-accent-strong");
    expect(audio("La voiture roule.")).toBeDefined();
  });

  it("says so when a tab has nothing", async () => {
    h.getNewsArticle.mockResolvedValue({ data: { ...structuredClone(ARTICLE), vocabulary: [] } });
    renderPage();
    expect(await screen.findByText("No vocabulary provided for this article.")).toBeInTheDocument();
  });

  it("reports the interaction once on open, and not when already done", async () => {
    const { unmount } = renderPage();
    await screen.findByText(/Premier paragraphe/);
    expect(h.interactWithNews).toHaveBeenCalledTimes(1);
    expect(h.interactWithNews).toHaveBeenCalledWith(7);
    unmount();
    h.interactWithNews.mockClear();
    h.getNewsArticle.mockResolvedValue({ data: { ...structuredClone(ARTICLE), interacted: true } });
    renderPage();
    await screen.findByText(/Premier paragraphe/);
    expect(h.interactWithNews).not.toHaveBeenCalled();
  });

  it("has no emoji", async () => {
    const { container } = renderPage();
    await screen.findByText(/Premier paragraphe/);
    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it("names the article's play button with a short label, not the article", async () => {
    renderPage();
    await screen.findByText(/Premier paragraphe/);
    const button = screen.getByRole("button", { name: "Listen to the article" });
    expect(button.getAttribute("aria-label")).not.toContain("Premier paragraphe");
  });

  it("shows a message and Retry when the request fails, and Retry loads the article", async () => {
    h.getNewsArticle.mockRejectedValueOnce(new Error("boom"));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not load this article.");
    expect(screen.getByRole("link", { name: "Back to news" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Le titre du jour" })).toBeInTheDocument();
    await waitFor(() => expect(h.getNewsArticle).toHaveBeenCalledTimes(2));
  });
});
