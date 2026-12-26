import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { shellRoute } from "../../test/routeTable";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";

const h = vi.hoisted(() => ({
  getNewsArticle: vi.fn(),
  interactWithNews: vi.fn(),
  getSavedWords: vi.fn(),
  saveWordToFlashcards: vi.fn(),
  user: { target_language: "fr" },
}));
vi.mock("../../api/news", () => ({
  getNewsArticle: h.getNewsArticle,
  interactWithNews: h.interactWithNews,
}));
vi.mock("../../api/progress", () => ({
  getSavedWords: h.getSavedWords,
  saveWordToFlashcards: h.saveWordToFlashcards,
}));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user: h.user, logout: vi.fn() }) }));
vi.mock("../../components/OnboardingModal", () => ({ default: () => null }));
vi.mock("../../components/AudioPlayButton", () => ({
  default: ({ text, label }) => <button type="button" data-audio={text} aria-label={label}>play</button>,
}));

// The real markWords, watched, to see how often the article is marked.
vi.mock("../../components/patterns/reading/markWords", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, markWords: vi.fn(actual.markWords) };
});

import Layout from "../../components/Layout";
import Surface from "../../components/shell/Surface";
import { markWords } from "../../components/patterns/reading/markWords";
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

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/news/7"]}>
      <Routes>
        <Route path="/news/:id" element={<NewsArticle />} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

// The page as App.jsx routes it: on the sky, inside the shell.
function renderInShell() {
  return render(
    <MemoryRouter initialEntries={["/news/7"]}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="news/:id" element={<Surface sky><NewsArticle /></Surface>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

// An article whose texts hold its own vocabulary and expressions, in both languages.
const MARKED = {
  ...ARTICLE,
  article_fr: "Ce matin, la voiture de Camille refuse de démarrer.\n\nElle a le cafard, puis elle prend la voiture de Léa.",
  article_en: "This morning, Camille's car will not start.\n\nShe feels blue, then takes the car of Léa.",
  vocabulary: [
    { french: "la voiture", english: "the car", pos: "nom", example_fr: "La voiture roule." },
    { french: "démarrer", english: "to start", pos: "verbe", example_fr: "Le moteur démarre." },
    { french: "absent", english: "missing", pos: "adj", example_fr: "" },
  ],
  expressions: [{ fr: "avoir le cafard", en: "to feel blue", note: "Informal." }, { fr: "le cafard", en: "the blues", note: "" }],
};
const articleText = () => screen.getByRole("region", { name: en.news.articleLabel });
// The marked words: inline buttons (role="button" on a span) in the article's text.
const marks = (el) => [...el.querySelectorAll('span[role="button"]')];

beforeEach(() => {
  vi.clearAllMocks();
  h.user = { target_language: "fr" };
  h.getNewsArticle.mockResolvedValue({ data: structuredClone(ARTICLE) });
  h.interactWithNews.mockResolvedValue({});
  h.getSavedWords.mockResolvedValue({ data: { saved: [] } });
  h.saveWordToFlashcards.mockResolvedValue({ data: { id: 3, saved: true, created: true } });
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

const audio = (text) => [...document.querySelectorAll("[data-audio]")].find((el) => el.dataset.audio === text);

describe("NewsArticle", () => {
  it("is a reading sheet: topic, level and minutes as chips, the paper and the date, the title and a back link", async () => {
    renderPage();
    const title = await screen.findByRole("heading", { level: 1, name: "Le titre du jour" });
    expect(screen.getByText(/Le Journal de Lingaru/)).toHaveAttribute("lang", "fr");
    expect(screen.getByText(/dimanche 29 novembre 2026/)).toBeInTheDocument();
    expect(screen.getByText("Politics")).toBeInTheDocument();
    expect(screen.getByText("B1")).toBeInTheDocument();
    expect(screen.getByText("3 min")).toBeInTheDocument();
    expect(screen.getByText("Un petit résumé")).toHaveAttribute("lang", "en");
    expect(screen.getByText("Le titre du jour")).toHaveAttribute("lang", "fr");
    expect(screen.getByRole("link", { name: "Back to news" })).toHaveAttribute("href", "/news");
    const sheet = title.closest("[data-reading-sheet]");
    expect(sheet.className).toMatch(/bg-\(--sheet-fill\)/);
    expect(sheet).toContainElement(screen.getByText("3 min"));
  });

  it("keeps the French signs of the title with their word; the English summary is as written", async () => {
    h.getNewsArticle.mockResolvedValue({ data: { ...ARTICLE, title: "Qui gagne ?", summary: "Result : a draw" } });
    renderPage();
    expect(await screen.findByRole("heading", { level: 1, name: "Qui gagne\u00a0?" })).toBeInTheDocument();
    expect(screen.getByText("Result : a draw").textContent).toBe("Result : a draw");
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
    expect(first.closest("[lang]")).toHaveAttribute("lang", "fr");
    const toggle = screen.getByRole("button", { name: "Show the translation" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    const panel = document.getElementById(toggle.getAttribute("aria-controls"));
    expect(panel).not.toBeVisible();
    expect(within(panel).getByText(/First paragraph/)).toHaveAttribute("lang", "en");
  });

  it("swaps the order for a learner of English", async () => {
    h.user = { target_language: "en" };
    renderPage();
    const first = await screen.findByText(/First paragraph/);
    expect(first.closest("[lang]")).toHaveAttribute("lang", "en");
    const toggle = screen.getByRole("button", { name: "Show the translation" });
    const panel = document.getElementById(toggle.getAttribute("aria-controls"));
    expect(within(panel).getByText(/Premier paragraphe/)).toHaveAttribute("lang", "fr");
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

  it("marks the article once: switching tabs does not mark it again", async () => {
    renderPage();
    await screen.findByText(/Premier paragraphe/);
    const marked = markWords.mock.calls.length;
    expect(marked).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole("tab", { name: /Expressions/ }));
    await userEvent.click(screen.getByRole("tab", { name: /Grammar/ }));
    expect(markWords.mock.calls.length).toBe(marked);
  });

  it("for a learner of English, shows the French examples as quiet translations, each with its play button", async () => {
    h.user = { target_language: "en" };
    renderPage();
    await screen.findByText(/First paragraph/);
    const vocab = screen.getByText("La voiture roule.");
    expect(vocab).toHaveAttribute("lang", "fr");
    expect(vocab).toHaveClass("text-fg-2");
    expect(vocab).not.toHaveClass("text-accent-strong");
    expect(audio("La voiture roule.")).toBeDefined();
    await userEvent.click(screen.getByRole("tab", { name: /Grammar/ }));
    const grammar = screen.getByText("Il faut que tu viennes.");
    expect(grammar).toHaveAttribute("lang", "fr");
    expect(grammar).toHaveClass("text-fg-2");
    expect(audio("Il faut que tu viennes.")).toBeDefined();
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
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We could not load this article.");
    // The shared state piece, inside the sheet: the error colour, no box of its own.
    expect(alert).toHaveClass("text-err");
    expect(alert.closest("[data-page-state]")).not.toHaveClass("glass");
    expect(screen.getByRole("link", { name: "Back to news" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Le titre du jour" })).toHaveFocus();
    await waitFor(() => expect(h.getNewsArticle).toHaveBeenCalledTimes(2));
  });

  it("says it is loading the article, in one quiet line on the sheet", async () => {
    h.getNewsArticle.mockReturnValue(new Promise(() => {}));
    renderPage();
    const line = screen.getByRole("status");
    expect(line).toHaveTextContent(en.news.loadingArticle);
    expect(line).toHaveAttribute("data-page-state", "loading");
    expect(screen.getByRole("link", { name: "Back to news" })).toBeInTheDocument();
  });

  it("marks the vocabulary and expressions in the French text, first occurrence only", async () => {
    h.getNewsArticle.mockResolvedValue({ data: structuredClone(MARKED) });
    renderPage();
    await screen.findByRole("heading", { level: 1 });
    // "avoir le cafard" is not in the text, so the shorter "le cafard" is; "absent" is nowhere.
    expect(marks(articleText()).map((b) => b.textContent)).toEqual(["la voiture", "démarrer", "le cafard"]);
    // The article reads exactly as written.
    expect(articleText().querySelector('[lang="fr"]').textContent).toBe(MARKED.article_fr.replace("\n\n", ""));
  });

  it("a marked word opens its card on Enter and tap; Escape closes and returns focus", async () => {
    const user = userEvent.setup();
    h.getNewsArticle.mockResolvedValue({ data: structuredClone(MARKED) });
    renderPage();
    const word = await screen.findByRole("button", { name: "démarrer" });
    word.focus();
    await user.keyboard("{Enter}");
    const card = screen.getByRole("dialog", { name: "démarrer" });
    expect(card).toHaveFocus();
    expect(within(card).getByText("to start")).toHaveAttribute("lang", "en");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(word).toHaveFocus();
    await user.click(word);
    expect(screen.getByRole("dialog", { name: "démarrer" })).toBeInTheDocument();
    await user.click(screen.getByRole("heading", { level: 1 }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Look it up opens the dictionary at that word", async () => {
    const user = userEvent.setup();
    h.getNewsArticle.mockResolvedValue({ data: structuredClone(MARKED) });
    renderPage();
    await user.click(await screen.findByRole("button", { name: "la voiture" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Look it up" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/dictionary?word=la%20voiture");
  });

  it("a word card offers Look it up and Save to flashcards", async () => {
    const user = userEvent.setup();
    h.getNewsArticle.mockResolvedValue({ data: structuredClone(MARKED) });
    renderPage();
    await user.click(await screen.findByRole("button", { name: "démarrer" }));
    const card = screen.getByRole("dialog", { name: "démarrer" });
    expect(within(card).getAllByRole("button").map((b) => b.textContent)).toEqual([en.reading.lookUp, en.reading.saveToFlashcards]);
    // One request for the article's marked words, as the page knows them.
    expect(h.getSavedWords).toHaveBeenCalledTimes(1);
    expect(h.getSavedWords).toHaveBeenCalledWith(["la voiture", "démarrer", "absent", "avoir le cafard", "le cafard"]);
  });

  it("saving from the article sends source news and the article id", async () => {
    const user = userEvent.setup();
    h.getNewsArticle.mockResolvedValue({ data: structuredClone(MARKED) });
    renderPage();
    await user.click(await screen.findByRole("button", { name: "démarrer" }));
    const save = within(screen.getByRole("dialog")).getByRole("button", { name: en.reading.saveToFlashcards });
    await user.click(save);
    expect(h.saveWordToFlashcards).toHaveBeenCalledTimes(1);
    expect(h.saveWordToFlashcards).toHaveBeenCalledWith({
      word: "démarrer",
      meaning: "to start",
      example: "Ce matin, la voiture de Camille refuse de démarrer.",
      source: "news",
      sourceId: 7,
    });
    const saved = await within(screen.getByRole("dialog")).findByRole("button", { name: en.reading.saved });
    expect(saved).toHaveAttribute("aria-disabled", "true");
    // The button keeps focus, so the card stays open.
    expect(saved).toHaveFocus();
  });

  it("a failed save says so in the card and leaves Save usable", async () => {
    const user = userEvent.setup();
    h.saveWordToFlashcards.mockRejectedValueOnce(new Error("offline"));
    h.getNewsArticle.mockResolvedValue({ data: structuredClone(MARKED) });
    renderPage();
    await user.click(await screen.findByRole("button", { name: "démarrer" }));
    const card = screen.getByRole("dialog");
    await user.click(within(card).getByRole("button", { name: en.reading.saveToFlashcards }));
    expect(await within(card).findByRole("status")).toHaveTextContent(en.reading.saveFailed);
    const save = within(card).getByRole("button", { name: en.reading.saveToFlashcards });
    expect(save).not.toHaveAttribute("aria-disabled");
    await user.click(save);
    expect(await within(card).findByRole("button", { name: en.reading.saved })).toBeInTheDocument();
    expect(h.saveWordToFlashcards).toHaveBeenCalledTimes(2);
  });

  it("a word already saved reads Saved when its card opens", async () => {
    const user = userEvent.setup();
    h.getSavedWords.mockResolvedValue({ data: { saved: ["la voiture"] } });
    h.getNewsArticle.mockResolvedValue({ data: structuredClone(MARKED) });
    renderPage();
    await waitFor(() => expect(h.getSavedWords).toHaveBeenCalled());
    await user.click(await screen.findByRole("button", { name: "la voiture" }));
    expect(await within(screen.getByRole("dialog")).findByRole("button", { name: en.reading.saved })).toHaveAttribute("aria-disabled", "true");
    await user.click(screen.getByRole("button", { name: "démarrer" }));
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: en.reading.saveToFlashcards })).not.toHaveAttribute("aria-disabled");
  });

  it("the saved state survives closing and reopening the card", async () => {
    const user = userEvent.setup();
    h.getNewsArticle.mockResolvedValue({ data: structuredClone(MARKED) });
    renderPage();
    const word = await screen.findByRole("button", { name: "démarrer" });
    await user.click(word);
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: en.reading.saveToFlashcards }));
    await within(screen.getByRole("dialog")).findByRole("button", { name: en.reading.saved });
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(word);
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: en.reading.saved })).toHaveAttribute("aria-disabled", "true");
    expect(h.saveWordToFlashcards).toHaveBeenCalledTimes(1);
    expect(h.getSavedWords).toHaveBeenCalledTimes(1);
  });

  it("the translation is never marked", async () => {
    h.getNewsArticle.mockResolvedValue({ data: structuredClone(MARKED) });
    const { unmount } = renderPage();
    const toggle = await screen.findByRole("button", { name: "Show the translation" });
    const panel = document.getElementById(toggle.getAttribute("aria-controls"));
    expect(panel).toHaveTextContent("the car");
    expect(panel.querySelector('[role="button"]')).toBeNull();
    unmount();

    // A learner of English: the English text is marked, the French translation is not.
    h.user = { target_language: "en" };
    renderPage();
    const toggleEn = await screen.findByRole("button", { name: "Show the translation" });
    expect(marks(articleText()).map((b) => b.textContent)).toEqual(["the car"]);
    const panelEn = document.getElementById(toggleEn.getAttribute("aria-controls"));
    expect(panelEn).toHaveTextContent("la voiture");
    expect(panelEn.querySelector('[role="button"]')).toBeNull();
  });

  it("for a learner of English, marks the English headwords with their French meaning", async () => {
    const user = userEvent.setup();
    h.user = { target_language: "en" };
    h.getNewsArticle.mockResolvedValue({
      data: { ...structuredClone(MARKED), vocabulary: [{ french: "la voiture", english: "the car", pos: "nom", example_fr: "" }], expressions: [] },
    });
    renderPage();
    const word = await screen.findByRole("button", { name: "the car" });
    expect(word.closest("[lang]")).toHaveAttribute("lang", "en");
    await user.click(word);
    expect(within(screen.getByRole("dialog", { name: "the car" })).getByText("la voiture")).toHaveAttribute("lang", "fr");
  });

  it("a learner of English saves the English word, its French meaning and the English sentence", async () => {
    const user = userEvent.setup();
    h.user = { target_language: "en" };
    h.getNewsArticle.mockResolvedValue({ data: structuredClone(MARKED) });
    renderPage();
    await user.click(await screen.findByRole("button", { name: "the car" }));
    await user.click(within(screen.getByRole("dialog")).getByRole("button", { name: en.reading.saveToFlashcards }));
    expect(h.saveWordToFlashcards).toHaveBeenCalledTimes(1);
    expect(h.saveWordToFlashcards).toHaveBeenCalledWith({
      word: "the car",
      meaning: "la voiture",
      example: "She feels blue, then takes the car of Léa.",
      source: "news",
      sourceId: 7,
    });
  });

  it("the article keeps translation, listen, the three lists (below the text) and the source link", async () => {
    renderPage();
    const text = await screen.findByText(/Premier paragraphe/);
    const tools = screen.getByRole("group", { name: en.reading.tools });
    const listen = within(tools).getByRole("button", { name: "Listen to the article" });
    expect(listen).toHaveAttribute("data-audio", "Premier paragraphe.\nSecond paragraphe.");
    const toggle = within(tools).getByRole("button", { name: "Show the translation" });
    await userEvent.click(toggle);
    expect(toggle).toHaveAccessibleName("Hide the translation");
    expect(document.getElementById(toggle.getAttribute("aria-controls"))).toBeVisible();
    // Text, then the tools, then "Words in this article" with its three tabs.
    const heading = screen.getByRole("heading", { level: 2, name: en.news.wordsInArticle });
    const follows = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(text, tools)).toBe(true);
    expect(follows(tools, heading)).toBe(true);
    const tabs = screen.getByRole("tablist", { name: en.news.wordsInArticle });
    expect(follows(heading, tabs)).toBe(true);
    expect(within(tabs).getAllByRole("tab")).toHaveLength(3);
    expect(screen.getByRole("link", { name: /Read the original article/ })).toHaveAttribute("href", "https://example.org/a");
  });

  it("speaks French with tu: Les mots de l'article, Cherche-le, identical keys, no em-dash", async () => {
    const user = userEvent.setup();
    await i18n.changeLanguage("fr");
    h.getNewsArticle.mockResolvedValue({ data: structuredClone(MARKED) });
    renderPage();
    expect(await screen.findByRole("heading", { level: 2, name: "Les mots de l'article" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "la voiture" }));
    expect(screen.getByRole("button", { name: "Cherche-le" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ajouter aux cartes mémoire" })).toBeInTheDocument();
    expect(Object.keys(fr.news).sort()).toEqual(Object.keys(en.news).sort());
    expect(Object.keys(fr.reading).sort()).toEqual(Object.keys(en.reading).sort());
    const dash = String.fromCodePoint(0x2014);
    for (const value of [fr.news.wordsInArticle, fr.reading.lookUp, fr.reading.tools, en.news.wordsInArticle, en.reading.lookUp, en.reading.tools]) {
      expect(value).not.toContain(dash);
    }
    expect(`${fr.news.wordsInArticle} ${fr.reading.lookUp} ${fr.reading.tools}`).not.toMatch(/\b(vous|votre|vos)\b/i);
  });

  it("the article sits on the sky with the menu", async () => {
    // App.jsx: the route declares <Surface sky>.
    expect(shellRoute("news/:id")).toEqual({
      element: "<Surface sky><NewsArticle /></Surface>",
      inGroup: false,
    });

    renderInShell();
    const title = await screen.findByRole("heading", { level: 1, name: "Le titre du jour" });
    expect(document.querySelector("header")).not.toBeNull();
    expect(screen.getByRole("navigation", { name: en.layout.mainNav })).toBeInTheDocument();
    expect(screen.getByRole("main").querySelector(".page-sheet")).toBeNull();
    expect(document.documentElement.dataset.chrome).not.toBe("focus");
    expect(title.closest("[data-reading-sheet]")).not.toBeNull();
  });

  it("says that an AI wrote a magazine article, with no source and no day", async () => {
    h.getNewsArticle.mockResolvedValue({ data: { ...ARTICLE, is_magazine: true, source_name: "", source_url: null } });
    renderPage();
    expect(await screen.findByText("Background article, written by AI for Lingaru")).toBeInTheDocument();
    expect(screen.getByText("Le Journal de Lingaru")).toBeInTheDocument();
    expect(screen.queryByText(/novembre 2026/)).toBeNull();
    expect(screen.queryByText("Source")).toBeNull();
    await act(() => i18n.changeLanguage("fr"));
    expect(screen.getByText("Article de fond, écrit par une IA pour Lingaru")).toBeInTheDocument();
  });

  it("says nothing of an AI on an article from a news source", async () => {
    renderPage();
    await screen.findByText("Le Monde");
    expect(screen.queryByText(/written by AI/)).toBeNull();
  });
});
