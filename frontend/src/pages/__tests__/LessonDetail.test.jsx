import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "../../i18n";

const h = vi.hoisted(() => ({ getLesson: vi.fn(), user: { target_language: "fr" } }));
vi.mock("../../api/content", () => ({ getLesson: h.getLesson, submitLessonVideo: vi.fn() }));
vi.mock("../../api/media", () => ({ generateTTS: vi.fn() }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => ({ showToast: vi.fn() }) }));

import LessonDetail from "../LessonDetail";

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
  reading_texts: [{ id: 3, title: "Au marche", content_fr: "Bonjour le marche.", content_en: "Hello the market." }],
  questions: [
    { id: 1, type: "mcq", prompt: "Q one" },
    { id: 2, type: "mcq", prompt: "Q two" },
    { id: 3, type: "mcq", prompt: "[VIDEO] Q video" },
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

beforeEach(() => {
  vi.clearAllMocks();
  h.user = { target_language: "fr" };
  h.getLesson.mockResolvedValue({ data: structuredClone(LESSON) });
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("LessonDetail", () => {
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
    const entry = (await screen.findByText("la pomme")).closest("li");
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
    expect(screen.getByText("Bonjour le marche.")).toBeInTheDocument();
    expect(screen.getByText("Hello the market.").compareDocumentPosition(screen.getByText("Bonjour le marche.")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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
    const toggle = screen.getByText("Show the translation");
    expect(toggle.closest("details")).not.toHaveAttribute("open");
    await userEvent.click(toggle);
    expect(screen.getByText("Hide the translation")).toBeInTheDocument();
    expect(screen.getByText("Hello the market.")).toBeInTheDocument();
  });

  it("shows the question count and a link to the quiz, without the video questions", async () => {
    renderPage();
    expect(await screen.findByText("2 questions")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start the quiz" })).toHaveAttribute("href", "/practice/quiz/7");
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
