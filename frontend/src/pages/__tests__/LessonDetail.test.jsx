import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { shellRoute } from "../../test/routeTable";
import i18n from "../../i18n";
import en from "../../locales/en.json";

const h = vi.hoisted(() => ({
  getLesson: vi.fn(),
  getSavedWords: vi.fn(),
  saveWordToFlashcards: vi.fn(),
  user: { target_language: "fr" },
}));
vi.mock("../../api/content", () => ({ getLesson: h.getLesson, submitLessonVideo: vi.fn() }));
vi.mock("../../api/progress", () => ({
  getSavedWords: h.getSavedWords,
  saveWordToFlashcards: h.saveWordToFlashcards,
}));
vi.mock("../../api/media", () => ({ generateTTS: vi.fn() }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => ({ showToast: vi.fn() }) }));

import LessonDetail from "../LessonDetail";
import { frenchSpaces } from "../../lib/text";
import { effectsRun } from "../../test/effectsRun";

const LESSON = {
  id: 7,
  title: "At the market",
  description: "LESSON-DESC",
  type: "vocab",
  topic: { id: 3, name_fr: "Les courses", name_en: "Shopping" },
  video: null,
  vocabulary: [
    {
      id: 1,
      french: "la pomme",
      english: "apple",
      gender: "feminine",
      part_of_speech: "noun",
      pronunciation: "pom",
      example_sentence: "Je mange une pomme.",
    },
  ],
  grammar_rules: [
    {
      id: 2,
      title: "The partitive",
      explanation: "Use it for amounts.\n\n| Gender | Form |\n| --- | --- |\n| masculine | du |",
      formula: "de + le = du",
      examples: ["Je veux du pain."],
      exceptions: ["After a negation, use de."],
    },
  ],
  // The French text holds the vocabulary's "la pomme", in its own paragraph.
  reading_texts: [
    { id: 3, title: "Au marche", content_fr: "Bonjour le marche.\n\nJe mange la pomme.", content_en: "Hello the market." },
  ],
  questions: [
    { id: 1, type: "mcq", prompt: "Q one", source: "seed" },
    { id: 2, type: "mcq", prompt: "Q two", source: "llm" },
    { id: 3, type: "mcq", prompt: "Q video", source: "video" },
  ],
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/lesson/7"]}>
      <Routes>
        <Route path="/lesson/:id" element={<LessonDetail />} />
      </Routes>
    </MemoryRouter>,
  );
}

// The vocabulary list, where each entry is set out.
const vocabularyList = async () => screen.findByRole("list", { name: "Vocabulary" });
// The marked words of the reading text: inline buttons that open a word card.
const marks = () => [...document.querySelectorAll('span[role="button"][aria-haspopup="dialog"]')];

beforeEach(() => {
  vi.clearAllMocks();
  h.user = { target_language: "fr" };
  h.getLesson.mockResolvedValue({ data: structuredClone(LESSON) });
  h.getSavedWords.mockResolvedValue({ data: { saved: [] } });
  h.saveWordToFlashcards.mockResolvedValue({ data: { id: 5, saved: true, created: true } });
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("LessonDetail", () => {
  it("sits on the sky as a Reading page", () => {
    expect(shellRoute("lesson/:id")).toEqual({ element: "<Surface sky><LessonDetail /></Surface>", inGroup: false });
  });

  it("is a reading sheet: the lesson's type as a chip, the title, a way back", async () => {
    renderPage();
    const title = await screen.findByRole("heading", { level: 1, name: "At the market" });
    const sheet = title.closest("[data-reading-sheet]");
    expect(sheet).not.toBeNull();
    expect(within(sheet.querySelector("[data-reading-meta]")).getByText(en.topic.types.vocabulary)).toBeInTheDocument();
  });

  it("marks the lesson's vocabulary in its reading text", async () => {
    renderPage();
    const word = await screen.findByRole("button", { name: "la pomme" });
    expect(word).toHaveAttribute("aria-haspopup", "dialog");
    expect(word.closest("[lang]")).toHaveAttribute("lang", "fr");
    expect(marks().map((m) => m.textContent)).toEqual(["la pomme"]);
    // One request for the lesson's words, as the page knows them. An effect sends it.
    await effectsRun();
    expect(h.getSavedWords).toHaveBeenCalledTimes(1);
    expect(h.getSavedWords).toHaveBeenCalledWith(["la pomme"]);
  });

  it("a marked word offers Look it up and Save to flashcards, saving with source lesson", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole("button", { name: "la pomme" }));
    const card = screen.getByRole("dialog", { name: "la pomme" });
    expect(within(card).getByText("apple")).toHaveAttribute("lang", "en");
    expect(within(card).getAllByRole("button").map((b) => b.textContent)).toEqual([en.reading.lookUp, en.reading.saveToFlashcards]);
    await user.click(within(card).getByRole("button", { name: en.reading.saveToFlashcards }));
    expect(h.saveWordToFlashcards).toHaveBeenCalledTimes(1);
    expect(h.saveWordToFlashcards).toHaveBeenCalledWith({
      word: "la pomme",
      meaning: "apple",
      example: "Je mange la pomme.",
      source: "lesson",
      sourceId: 7,
    });
    expect(await within(card).findByRole("button", { name: en.reading.saved })).toHaveAttribute("aria-disabled", "true");
  });

  it("marks the English text for a learner of English", async () => {
    const user = userEvent.setup();
    h.user = { target_language: "en" };
    const lesson = structuredClone(LESSON);
    lesson.reading_texts[0].content_en = "Hello the market.\n\nI eat the apple.";
    h.getLesson.mockResolvedValue({ data: lesson });
    renderPage();
    const word = await screen.findByRole("button", { name: "apple" });
    expect(word.closest("[lang]")).toHaveAttribute("lang", "en");
    expect(marks().map((m) => m.textContent)).toEqual(["apple"]);
    await user.click(word);
    const card = screen.getByRole("dialog", { name: "apple" });
    expect(within(card).getByText("la pomme")).toHaveAttribute("lang", "fr");
    await user.click(within(card).getByRole("button", { name: en.reading.saveToFlashcards }));
    expect(h.saveWordToFlashcards).toHaveBeenCalledWith({
      word: "apple",
      meaning: "la pomme",
      example: "I eat the apple.",
      source: "lesson",
      sourceId: 7,
    });
  });

  it("gives each reading text a Listen button", async () => {
    renderPage();
    expect(await screen.findByRole("button", { name: en.lesson.listenReading })).toBeInTheDocument();
  });

  it("shows the loading line inside the reading sheet", async () => {
    h.getLesson.mockReturnValue(new Promise(() => {}));
    renderPage();
    const line = screen.getByRole("status");
    expect(line).toHaveTextContent(en.lesson.loading);
    expect(line).toHaveAttribute("data-page-state", "loading");
    expect(line.closest("[data-reading-sheet]")).not.toBeNull();
    expect(screen.getByRole("link", { name: en.lesson.allTopics })).toHaveAttribute("href", "/topics");
  });

  it("shows the title and a link back to the topic, named after it", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { level: 1, name: "At the market" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Les courses" })).toHaveAttribute("href", "/topics/3");
  });

  it("keeps today's order: vocabulary, grammar rules, reading, practice", async () => {
    renderPage();
    await screen.findByRole("heading", { level: 1 });
    const names = screen.getAllByRole("heading", { level: 2 }).map((x) => x.textContent);
    expect(names.map((n) => n.replace(/\d+$/, ""))).toEqual(["Vocabulary", "Grammar rules", "Reading", "Practice"]);
  });

  it("sets a vocabulary entry: word, notes, translation, example with play buttons", async () => {
    renderPage();
    const entry = within(await vocabularyList()).getByText("la pomme").closest("li");
    expect(within(entry).getByText("feminine, noun")).toBeInTheDocument();
    expect(within(entry).getByText("apple")).toBeInTheDocument();
    expect(within(entry).getByText("Je mange une pomme.")).toHaveAttribute("lang", "fr");
    expect(within(entry).getAllByRole("button")).toHaveLength(2);
  });

  it("swaps the word and the translation for a learner of English", async () => {
    h.user = { target_language: "en" };
    renderPage();
    const entry = (await screen.findByText("apple")).closest("li");
    expect(entry.querySelector("span.font-editorial")).toHaveTextContent("apple");
    expect(within(entry).getByText("la pomme")).toBeInTheDocument();
    expect(within(entry).queryByText("/pom/")).not.toBeInTheDocument();
  });

  it("shows no gender note beside the English headword of a learner of English", async () => {
    h.user = { target_language: "en" };
    renderPage();
    const entry = (await screen.findByText("apple")).closest("li");
    expect(within(entry).queryByText(/feminine/)).not.toBeInTheDocument();
    expect(within(entry).getByText("noun")).toBeInTheDocument();
  });

  it("sets the reading in the language being learned for a learner of English", async () => {
    h.user = { target_language: "en" };
    renderPage();
    const body = await screen.findByText("Hello the market.");
    expect(body.closest("[lang]")).toHaveAttribute("lang", "en");
    await userEvent.click(screen.getByText("Show the translation"));
    // The translation panel holds the whole French text, both paragraphs.
    const translation = screen.getByText(/Bonjour le marche\./);
    expect(translation).toBeInTheDocument();
    expect(screen.getByText("Hello the market.").compareDocumentPosition(translation) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("sets a grammar rule: a table, the formula apart, examples, exceptions", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { level: 3, name: "The partitive" })).toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByText("de + le = du")).toHaveClass("border-l-2", "border-line-strong");
    expect(screen.getByText("Je veux du pain.")).toBeInTheDocument();
    expect(screen.getByText("After a negation, use de.")).toBeInTheDocument();
  });

  it("sets the reading as prose with the translation behind a toggle", async () => {
    renderPage();
    await screen.findByText("Bonjour le marche.");
    const toggle = screen.getByRole("button", { name: "Show the translation" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    expect(screen.getByText("Hide the translation")).toBeInTheDocument();
    expect(screen.getByText("Hello the market.")).toBeInTheDocument();
  });

  it("counts every question the quiz gives, those from the video too, and links to it", async () => {
    renderPage();
    expect(await screen.findByText("3 questions")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start the quiz" })).toHaveAttribute("href", "/practice/quiz/7");
  });

  it("names how many of them come from the video beside the video", async () => {
    const lesson = structuredClone(LESSON);
    lesson.video = { youtube_id: "", status: "ready", vocabulary: [], expressions: [] };
    h.getLesson.mockResolvedValue({ data: lesson });
    renderPage();
    expect(await screen.findByText("1 question based on this video")).toBeInTheDocument();
    expect(screen.getByText("3 questions")).toBeInTheDocument();
  });

  it("shows no practice part for a lesson without questions", async () => {
    h.getLesson.mockResolvedValue({ data: { ...structuredClone(LESSON), questions: [] } });
    renderPage();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("heading", { level: 2, name: "Practice" })).not.toBeInTheDocument();
  });

  it("does not show the lesson description or any emoji", async () => {
    const { container } = renderPage();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByText("LESSON-DESC")).not.toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it("is in French when the language is French", async () => {
    await i18n.changeLanguage("fr");
    renderPage();
    expect(await screen.findByRole("heading", { level: 2, name: /Vocabulaire/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Commencer le quiz" })).toBeInTheDocument();
  });

  it("shows a message and Retry when the request fails, and loads on Retry", async () => {
    h.getLesson.mockRejectedValueOnce(new Error("boom"));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not load this lesson.");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { level: 1, name: "At the market" })).toBeInTheDocument();
    expect(h.getLesson).toHaveBeenCalledTimes(2);
  });
});

describe("LessonDetail of a note's quiz", () => {
  const quiz = { ...LESSON, title: "Quiz : Au bureau", content: { note_id: 12, note_number: 5 } };

  it("goes back to the French note, not to the topic no list shows", async () => {
    h.getLesson.mockResolvedValue({ data: { ...quiz, topic: { id: 9, name_fr: "Nos notes" } } });
    renderPage();
    const title = await screen.findByRole("heading", { level: 1, name: frenchSpaces(quiz.title, "fr") });
    expect(title.querySelector('[lang="fr"]')).toHaveTextContent(quiz.title);
    expect(screen.getByRole("link", { name: "Full note" })).toHaveAttribute("href", "/our-notes/12");
    expect(screen.queryByRole("link", { name: "Nos notes" })).toBeNull();
  });

  it("goes back to the topic for a learner of English, as before", async () => {
    h.user = { target_language: "en" };
    h.getLesson.mockResolvedValue({ data: { ...quiz, topic: { id: 9, name_fr: "Our Notes" } } });
    renderPage();
    expect(await screen.findByRole("link", { name: "Our Notes" })).toHaveAttribute("href", "/topics/9");
  });
});

describe("LessonDetail reading titles", () => {
  it("keep their French signs with their word", async () => {
    const texts = [{ ...LESSON.reading_texts[0], title: "Où aller ?" }];
    h.getLesson.mockResolvedValue({ data: { ...LESSON, reading_texts: texts } });
    renderPage();
    expect(await screen.findByRole("heading", { level: 3, name: "Où aller\u00a0?" })).toBeInTheDocument();
  });
});

describe("LessonDetail title language", () => {
  const titled = async (title) => {
    h.getLesson.mockResolvedValue({ data: { ...LESSON, title } });
    renderPage();
    return screen.findByRole("heading", { level: 1, name: frenchSpaces(title, "fr") });
  };

  beforeEach(() => {
    h.user = { target_language: "fr" };
    h.getSavedWords.mockResolvedValue({ data: [] });
  });

  it.each(["Vocabulaire : Les courses", "Expressions cl\u00e9s : Les courses", "Au marche"])(
    "marks the French title %s",
    async (title) => {
      expect((await titled(title)).querySelector('[lang="fr"]')).toHaveTextContent(title);
    },
  );

  it.each([["fr", "apple", "en"], ["en", "la pomme", "fr"]])(
    "for a learner of %s the meaning %s is marked %s",
    async (learned, meaning, lang) => {
      h.user = { target_language: learned };
      h.getLesson.mockResolvedValue({ data: { ...LESSON, reading_texts: [] } });
      renderPage();
      expect(await screen.findByText(meaning)).toHaveAttribute("lang", lang);
    },
  );

  it("marks the title of a reading text", async () => {
    await titled("At the market");
    expect(screen.getByRole("heading", { level: 3, name: "Au marche" }).querySelector('[lang="fr"]')).not.toBeNull();
  });

  it("leaves an English title unmarked", async () => {
    expect((await titled("At the market")).querySelector("[lang]")).toBeNull();
  });
});
