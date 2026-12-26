import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

/*
 * The cards of the chat speak the interface's language: their buttons, labels
 * and lines. The words to learn stay as they are, marked as French.
 */

const api = vi.hoisted(() => ({
  get: vi.fn(),
  getRandomVocabulary: vi.fn(),
  startDictation: vi.fn(),
  checkDictation: vi.fn(),
  getConjugationVerbs: vi.fn(),
  getGrammarTopic: vi.fn(),
}));
vi.mock("../../../api/client", () => ({ default: { get: api.get } }));
vi.mock("../../../api/content", async (importActual) => ({
  ...(await importActual()),
  getRandomVocabulary: api.getRandomVocabulary,
}));
vi.mock("../../../api/media", () => ({
  generateTTS: () => Promise.resolve({ data: { audio_url: "/media/gare.mp3" } }),
  startDictation: api.startDictation,
  checkDictation: api.checkDictation,
}));
vi.mock("../../../api/progress", () => ({
  getConjugationVerbs: api.getConjugationVerbs,
  checkConjugation: vi.fn(),
  getFlashcards: vi.fn(),
}));
vi.mock("../../../api/grammar", () => ({ getGrammarTopic: api.getGrammarTopic }));
vi.mock("../../../contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, target_language: "fr" } }),
}));

import i18n from "../../../i18n";
import QuizBlock from "../../QuizBlock";
import ActionBlock from "../ActionBlock";
import AudioBlock from "../AudioBlock";
import ConjugationTableBlock from "../ConjugationTableBlock";
import FeatureWidgetBlock from "../FeatureWidgetBlock";
import QuizBlockV2 from "../QuizBlockV2";

const GARE = { id: 1, french: "la gare", english: "station", gender: "f" };

const speak = (language) => act(() => i18n.changeLanguage(language));
const draw = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>).container;
const press = (name) => userEvent.click(screen.getByRole("button", { name }));
const widget = (name) => draw(<FeatureWidgetBlock block={{ widget: name }} />);

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.getRandomVocabulary.mockResolvedValue({ data: [GARE] });
  vi.stubGlobal("Audio", class { play() { return Promise.resolve(); } });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await speak("en");
});

describe("a lesson's quiz in the chat", () => {
  const data = { questions: [{ question: "2 + 2 ?", options: ["3", "4"], correct: 1 }] };
  const play = async (language, seeScore) => {
    await speak(language);
    const container = draw(<QuizBlock data={data} />);
    const asked = container.textContent;
    await press(/3/);
    const wrong = container.textContent;
    await press(seeScore);
    return [asked, wrong, container.textContent];
  };

  it("in English", async () => {
    const [asked, wrong, done] = await play("en", "See the score");
    expect(asked).toMatch(/^DrillQuestion 1 \/ 1/);
    expect(asked).toContain("Previous");
    expect(wrong).toContain("Not quite");
    expect(wrong).toContain("The right answer: B. 4");
    expect(done).toMatch(/^Drill done/);
    expect(done).toContain("You: A. 3");
    expect(done).toMatch(/Let's come back to it with a clear head\.Again$/);
  });

  it("in French", async () => {
    const [asked, wrong, done] = await play("fr", "Voir le score");
    expect(asked).toMatch(/^ExerciceQuestion 1 \/ 1/);
    expect(wrong).toContain("La bonne réponse\u00a0: B. 4");
    expect(done).toContain("Toi\u00a0: A. 3");
  });
});

describe("the assistant's quiz", () => {
  const KINDS = {
    mcq: { options: ["a", "b"], correct: 0 },
    multi: { options: ["a", "b"], correct: [0] },
    true_false: { correct: true },
    matching: { pairs: [{ left: "chat", right: "cat" }] },
    short: { accept: ["oui"] },
  };
  const show = (kind) => draw(<QuizBlockV2 block={{ questions: [{ kind, prompt: "?", ...KINDS[kind] }] }} />).textContent;

  it.each([
    ["en", { mcq: "Multiple choice", multi: "Several answers", true_false: "True / false", matching: "Matching", short: "Short answer" }],
    ["fr", { mcq: "Choix multiple", multi: "Plusieurs réponses", true_false: "Vrai / faux", matching: "Associer", short: "Réponse courte" }],
  ])("names each kind of question (%s)", async (language, names) => {
    await speak(language);
    for (const kind of Object.keys(KINDS)) expect(show(kind)).toContain(`Quiz · ${names[kind]}`);
  });

  it("in English: the answers, a wrong one and the end", async () => {
    show("true_false");
    await press("False");
    await press("Check");
    expect(screen.getByText("Not quite")).toBeInTheDocument();
    await press("See the score");
    expect(screen.getByText("Quiz done")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Again" })).toBeInTheDocument();
  });

  it("in French: a typed answer says tu", async () => {
    await speak("fr");
    show("short");
    const field = screen.getByRole("textbox", { name: "Ta réponse" });
    expect(field).toHaveAttribute("placeholder", "Tape ta réponse…");
    await userEvent.type(field, "non");
    await press("Vérifier");
    expect(screen.getByText(/^Réponses acceptées/)).toHaveTextContent("Réponses acceptées : oui");
  });
});

describe("the small cards", () => {
  const all = () =>
    draw(
      <>
        <ActionBlock block={{ route: "/news", label: "Go" }} />
        <AudioBlock block={{ text: "Salut", lang: "fr" }} />
        <ConjugationTableBlock block={{ verb: "aller", tense: "présent", rows: [{ pronoun: "je", form: "vais" }] }} />
        <FeatureWidgetBlock block={{ widget: "minigame" }} />
      </>,
    ).textContent;

  it("in English", () => {
    const text = all();
    for (const part of ["Open this part of the app.", "Listen", "Conjugation · présent", "Mini game", "See all the games →", "Choose a game"]) {
      expect(text).toContain(part);
    }
  });

  it("in French", async () => {
    await speak("fr");
    const text = all();
    for (const part of ["Ouvrir cette section dans l'app.", "Écouter", "Conjugaison · présent", "Mini-jeu", "Voir tous les jeux →", "Choisir un jeu"]) {
      expect(text).toContain(part);
    }
  });

  it("the news, there or not", async () => {
    api.get.mockResolvedValue({ data: { results: { articles: [{ id: 4, title: "Le tram", is_magazine: true, read_minutes: 3 }] } } });
    const { textContent } = widget("news");
    expect(textContent).toContain("Loading…");
    expect(await screen.findByText("Written by an AI · 3 min")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "All the news →" })).toBeInTheDocument();
    api.get.mockResolvedValue({ data: { results: { articles: [] } } });
    widget("news");
    expect(await screen.findByText("No news of the day for now.")).toBeInTheDocument();
  });
});

describe("the practice cards with nothing to practise", () => {
  const EMPTY = {
    word_scramble: ["Word Scramble", "No word to scramble for now."],
    gender_snap: ["Gender Snap", "No nouns with a gender to practise yet."],
    missing_letter: ["Missing Letter", "No words to complete yet."],
    speed_round: ["Speed Round", "Not enough vocabulary to make a question."],
    match_pairs: ["Match Pairs", "Not enough vocabulary to make pairs."],
    listening_challenge: ["Listening Challenge", "No words to listen to yet."],
    conjugation: ["Conjugation", "No verb to conjugate for now."],
    dictation: ["Quick dictation", "Could not start the dictation."],
    grammar_topic: ["Grammar", "Ask a more precise question so that I can find the right topic."],
  };
  beforeEach(() => {
    api.getRandomVocabulary.mockResolvedValue({ data: [] });
    api.getConjugationVerbs.mockResolvedValue({ data: { verbs: [], tenses: [] } });
    api.startDictation.mockRejectedValue(new Error("offline"));
  });

  it.each(Object.entries(EMPTY))("%s in English", async (name, [title, line]) => {
    widget(name);
    expect(await screen.findByText(line)).toBeInTheDocument();
    expect(screen.getByText(title)).toBeInTheDocument();
  });

  it("a game has the name the French pages give it", async () => {
    await speak("fr");
    widget("word_scramble");
    expect(await screen.findByText("Pas de mot à mélanger pour le moment.")).toBeInTheDocument();
    expect(screen.getByText("Mots mélangés")).toBeInTheDocument();
  });
});

describe("a practice card, one answer", () => {
  it("gender: a French noun in an English sentence", async () => {
    widget("gender_snap");
    expect(await screen.findByText("What is the gender of:")).toBeInTheDocument();
    await press("le");
    const line = screen.getByText(/The answer was/);
    expect(line).toHaveTextContent("Not quite. The answer was la gare.");
    expect(screen.getByText("la gare")).toHaveAttribute("lang", "fr");
    expect(screen.getByRole("button", { name: "Another one" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the full session →" })).toBeInTheDocument();
  });

  it("dictation: what was expected, and a score with its French spacing", async () => {
    await speak("fr");
    api.startDictation.mockResolvedValue({ data: { audio_clip: { id: 5, audio_url: "/media/d.mp3" } } });
    api.checkDictation.mockResolvedValue({ data: { correct: false, expected: "Salut", user_text: "Salu", accuracy: 0.8 } });
    widget("dictation");
    await userEvent.type(await screen.findByRole("textbox"), "Salu{Enter}");
    expect((await screen.findByText(/^Score/)).textContent).toBe("Score\u00a0: 80\u00a0%");
    expect(screen.getByText(/^Attendu/)).toBeInTheDocument();
  });

  it("dictation: a reason only in English gives way to the page's own line in French", async () => {
    await speak("fr");
    api.startDictation.mockRejectedValue({ response: { data: { detail: "Something else broke." } } });
    widget("dictation");
    expect(await screen.findByText("Impossible de lancer la dictée.")).toBeInTheDocument();
  });
});
