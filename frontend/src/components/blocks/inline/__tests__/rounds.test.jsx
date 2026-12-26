import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";

/*
 * The chat's widgets from one round to the next: the next round starts clean
 * and shows "Chargement…" while it is asked for. Every API is a stand-in.
 */

const api = vi.hoisted(() => ({
  getRandomVocabulary: vi.fn(),
  generateTTS: vi.fn(),
  startDictation: vi.fn(),
  checkDictation: vi.fn(),
  getConjugationVerbs: vi.fn(),
  checkConjugation: vi.fn(),
  getFlashcards: vi.fn(),
  submitSRSReview: vi.fn(),
  undoSRSReview: vi.fn(),
  getGrammarTopic: vi.fn(),
  get: vi.fn(),
}));

const auth = vi.hoisted(() => ({ language: "fr" }));

vi.mock("../../../../api/content", async (importActual) => ({
  ...(await importActual()),
  getRandomVocabulary: api.getRandomVocabulary,
}));
vi.mock("../../../../api/media", () => ({
  generateTTS: api.generateTTS,
  startDictation: api.startDictation,
  checkDictation: api.checkDictation,
}));
vi.mock("../../../../api/progress", () => ({
  getConjugationVerbs: api.getConjugationVerbs,
  checkConjugation: api.checkConjugation,
  getFlashcards: api.getFlashcards,
  submitSRSReview: api.submitSRSReview,
  undoSRSReview: api.undoSRSReview,
}));
vi.mock("../../../../api/grammar", () => ({ getGrammarTopic: api.getGrammarTopic }));
vi.mock("../../../../api/client", () => ({ default: { get: api.get } }));
vi.mock("../../../../contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, target_language: auth.language } }),
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k) => k }) }));

import WordScrambleInline from "../WordScrambleInline";
import MissingLetterInline from "../MissingLetterInline";
import MatchPairsInline from "../MatchPairsInline";
import SpeedRoundInline from "../SpeedRoundInline";
import ListeningChallengeInline from "../ListeningChallengeInline";
import GenderSnapInline from "../GenderSnapInline";
import DictationInline from "../DictationInline";
import ConjugationInline from "../ConjugationInline";
import FlashcardsInline from "../FlashcardsInline";
import GrammarTopicInline from "../GrammarTopicInline";
import FeatureWidgetBlock from "../../FeatureWidgetBlock";

const WORDS = [
  { id: 1, french: "la gare", english: "station", gender: "f" },
  { id: 2, french: "le pont", english: "bridge", gender: "m" },
  { id: 3, french: "la rue", english: "street", gender: "f" },
  { id: 4, french: "le port", english: "harbour", gender: "m" },
];

const draw = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>);
const again = () => screen.getByRole("button", { name: "Encore" });
// The next request never answers until the test lets it.
function held(fn) {
  let release;
  fn.mockImplementationOnce(() => new Promise((resolve) => (release = resolve)));
  return (value) => release(value);
}

beforeEach(() => {
  vi.spyOn(Math, "random").mockReturnValue(0.99);
  localStorage.clear();
  auth.language = "fr";
  for (const fn of Object.values(api)) fn.mockReset();
  api.generateTTS.mockResolvedValue({ data: { audio_url: "/media/gare.mp3" } });
  vi.stubGlobal("Audio", class { play() { return Promise.resolve(); } });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// Answers one round, presses Encore, and sees the loading line and a clean round.
async function nextRound({ answer, fetch, data, clean }) {
  const user = userEvent.setup();
  await answer(user);
  const release = held(fetch);
  await user.click(again());
  expect(screen.getByText("Chargement…")).toBeTruthy();
  release(data);
  await waitFor(() => expect(screen.queryByText("Chargement…")).toBeNull());
  expect(screen.queryByRole("button", { name: "Encore" })).toBeNull();
  await clean();
  expect(fetch).toHaveBeenCalledTimes(2);
}

describe("chat widgets: the names of their fields", () => {
  it("missing letter and listening: what to type", async () => {
    api.getRandomVocabulary.mockResolvedValue({ data: [WORDS[1]] });
    const { unmount } = draw(<MissingLetterInline />);
    expect(await screen.findByRole("textbox", { name: "La lettre qui manque" })).toBeTruthy();
    unmount();
    draw(<ListeningChallengeInline />);
    expect(await screen.findByRole("textbox", { name: "Le mot que tu entends" })).toBeTruthy();
  });

  it("word scramble: an empty place says so", async () => {
    api.getRandomVocabulary.mockResolvedValue({ data: [{ ...WORDS[0], french: "ab" }] });
    const user = userEvent.setup();
    draw(<WordScrambleInline />);
    expect(await screen.findByRole("button", { name: "Place 1, vide" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Place 2, vide" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "B" }));
    expect(screen.queryByRole("button", { name: "Place 1, vide" })).toBeNull();
  });

  it("dictation: what to type", async () => {
    api.startDictation.mockResolvedValue({ data: { audio_clip: { id: 5, audio_url: "/media/d.mp3" } } });
    draw(<DictationInline />);
    expect(await screen.findByRole("textbox", { name: "Ce que tu entends" })).toBeTruthy();
  });

  it("conjugation: the verb, the tense and the person", async () => {
    api.getConjugationVerbs.mockResolvedValue({ data: { verbs: ["finir"], tenses: ["présent"], subjects: ["nous"] } });
    draw(<ConjugationInline />);
    expect(await screen.findByRole("textbox", { name: /^finir, présent, / })).toBeTruthy();
  });
});

describe("chat widgets: the next round", () => {
  it("word scramble: empty slots, unused letters", async () => {
    const data = { data: [{ ...WORDS[0], french: "gare" }] };
    api.getRandomVocabulary.mockResolvedValue(data);
    draw(<WordScrambleInline />);
    await screen.findByText("station");
    await nextRound({
      answer: async (user) => {
        for (const letter of "gare") {
          await user.click(screen.getAllByRole("button", { name: letter.toUpperCase() }).find((b) => !b.disabled));
        }
        await screen.findByText(/Bravo/);
      },
      fetch: api.getRandomVocabulary,
      data,
      clean: () => {
        expect(screen.queryByText(/Bravo/)).toBeNull();
        expect(screen.getByRole("button", { name: "G" }).disabled).toBe(false);
      },
    });
  });

  it("word scramble: a wrong order says so", async () => {
    api.getRandomVocabulary.mockResolvedValue({ data: [{ ...WORDS[0], french: "ab" }] });
    const user = userEvent.setup();
    draw(<WordScrambleInline />);
    await screen.findByText("station");
    await user.click(screen.getByRole("button", { name: "B" }));
    await user.click(screen.getByRole("button", { name: "A" }));
    expect(await screen.findByText(/Pas tout à fait/)).toBeTruthy();
  });

  it("missing letter: an empty field", async () => {
    const data = { data: [WORDS[1]] };
    api.getRandomVocabulary.mockResolvedValue(data);
    draw(<MissingLetterInline />);
    await screen.findByRole("textbox");
    await nextRound({
      answer: async (user) => {
        await user.type(screen.getByRole("textbox"), "t");
        await user.click(screen.getByRole("button", { name: "Valider" }));
      },
      fetch: api.getRandomVocabulary,
      data,
      clean: () => expect(screen.getByRole("textbox").value).toBe(""),
    });
  });

  it("match pairs: every card open again", async () => {
    const data = { data: WORDS };
    api.getRandomVocabulary.mockResolvedValue(data);
    draw(<MatchPairsInline />);
    await screen.findByRole("button", { name: "la gare" });
    await nextRound({
      answer: async (user) => {
        for (const w of WORDS) {
          await user.click(screen.getByRole("button", { name: w.french }));
          await user.click(screen.getByRole("button", { name: w.english }));
        }
      },
      fetch: api.getRandomVocabulary,
      data,
      clean: () => {
        expect(screen.getByText("0/4 paires")).toBeTruthy();
        expect(screen.getByRole("button", { name: "la gare" }).disabled).toBe(false);
      },
    });
  });

  it("speed round: nothing picked", async () => {
    const data = { data: WORDS };
    api.getRandomVocabulary.mockResolvedValue(data);
    draw(<SpeedRoundInline />);
    await screen.findByText("La traduction est-elle correcte ?");
    await nextRound({
      answer: (user) => user.click(screen.getByRole("button", { name: "Correct" })),
      fetch: api.getRandomVocabulary,
      data,
      clean: () => expect(screen.queryByText("Bonne réponse !")).toBeNull(),
    });
  });

  it("listening: an empty field and a new sound", async () => {
    const data = { data: [WORDS[0]] };
    api.getRandomVocabulary.mockResolvedValue(data);
    draw(<ListeningChallengeInline />);
    await screen.findByPlaceholderText(/Tape le mot/);
    await nextRound({
      answer: async (user) => {
        await user.type(screen.getByPlaceholderText(/Tape le mot/), "gare");
        await user.click(screen.getByRole("button", { name: "Valider" }));
      },
      fetch: api.getRandomVocabulary,
      data,
      clean: async () => {
        expect(screen.getByPlaceholderText(/Tape le mot/).value).toBe("");
        await waitFor(() => expect(api.generateTTS).toHaveBeenCalledTimes(2));
        expect(api.generateTTS).toHaveBeenLastCalledWith("la gare", "fr");
      },
    });
  });

  it("gender snap: nothing picked", async () => {
    const data = { data: [WORDS[0]] };
    api.getRandomVocabulary.mockResolvedValue(data);
    draw(<GenderSnapInline />);
    await screen.findByText("gare");
    await nextRound({
      answer: (user) => user.click(screen.getByRole("button", { name: "la" })),
      fetch: api.getRandomVocabulary,
      data,
      clean: () => expect(screen.getByRole("button", { name: "la" }).disabled).toBe(false),
    });
  });

  it("dictation: an empty field", async () => {
    const data = { data: { audio_clip: { id: 5, audio_url: "/media/d.mp3" } } };
    api.startDictation.mockResolvedValue(data);
    api.checkDictation.mockResolvedValue({ data: { correct: true, expected: "Salut", user_text: "Salut" } });
    draw(<DictationInline />);
    await screen.findByRole("textbox");
    await nextRound({
      answer: async (user) => {
        await user.type(screen.getByRole("textbox"), "Salut");
        await user.click(screen.getByRole("button", { name: "Valider" }));
      },
      fetch: api.startDictation,
      data,
      clean: () => expect(screen.getByRole("textbox").value).toBe(""),
    });
  });

  it("conjugation: asks only forms the bank has, and writes j' with its form", async () => {
    // Math.random is 0.99: the last verb, its last tense, its last pronoun.
    api.getConjugationVerbs.mockResolvedValue({ data: {
      verbs: ["aller", "avoir"],
      tenses: ["imparfait", "present"],
      conjugations: { aller: { present: ["je", "tu"] }, avoir: { imparfait: ["tu", "j'"] } },
    } });
    api.checkConjugation.mockResolvedValue({ data: { is_correct: false, correct_answer: "avais" } });
    const user = userEvent.setup();
    draw(<ConjugationInline />);
    await user.type(await screen.findByRole("textbox", { name: "avoir, imparfait, j'" }), "a{Enter}");
    expect(await screen.findByText("Forme correcte : j'avais")).toBeTruthy();
    expect(api.checkConjugation).toHaveBeenCalledWith("avoir", "imparfait", "j'", "a");
  });

  it("conjugation: a verb with its accents", async () => {
    api.getConjugationVerbs.mockResolvedValue({ data: {
      verbs: ["etre"], tenses: ["present"], labels: { etre: "être" }, conjugations: { etre: { present: ["vous"] } },
    } });
    api.checkConjugation.mockResolvedValue({ data: { is_correct: true, correct_answer: "êtes" } });
    const user = userEvent.setup();
    draw(<ConjugationInline />);
    expect(await screen.findByText("être")).toBeTruthy();
    await user.type(screen.getByRole("textbox", { name: "être, present, vous" }), "êtes{Enter}");
    expect(api.checkConjugation).toHaveBeenCalledWith("etre", "present", "vous", "êtes");
  });

  it.each([
    ["passe_compose", "Conjugue le verbealler au passé composé", "aller, passé composé, vous"],
    ["imparfait", "Conjugue le verbealler à l'imparfait", "aller, imparfait, vous"],
  ])("conjugation: the sentence names the tense in good French (%s)", async (tense, sentence, field) => {
    api.getConjugationVerbs.mockResolvedValue({ data: {
      verbs: ["aller"], tenses: [tense], labels: {}, tense_labels: { passe_compose: "passé composé" },
      conjugations: { aller: { [tense]: ["vous"] } },
    } });
    api.checkConjugation.mockResolvedValue({ data: { is_correct: true, correct_answer: "alliez" } });
    const user = userEvent.setup();
    const { container } = draw(<ConjugationInline />);
    await user.type(await screen.findByRole("textbox", { name: field }), "alliez{Enter}");
    expect(container.textContent).toContain(sentence);
    expect(api.checkConjugation).toHaveBeenCalledWith("aller", tense, "vous", "alliez");
  });

  it("conjugation: a check that fails is no wrong answer, and there is a way on", async () => {
    api.getConjugationVerbs.mockResolvedValue({ data: { verbs: ["aller"], tenses: ["present"], conjugations: { aller: { present: ["je"] } } } });
    api.checkConjugation.mockRejectedValueOnce({ response: { status: 404, data: { detail: "No data." } } });
    const user = userEvent.setup();
    draw(<ConjugationInline />);
    await user.type(await screen.findByRole("textbox"), "vais{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("practice.conjugation.checkError");
    expect(screen.queryByText(/Forme correcte|N\/A|0\/1/)).toBeNull();
    expect(screen.getByRole("textbox").value).toBe("vais");
    // The same answer again, or another question.
    expect(screen.getByRole("button", { name: "Valider" }).disabled).toBe(false);
    await user.click(screen.getByRole("button", { name: "Autre question" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("textbox").value).toBe("");
  });

  it("conjugation: a round from the verbs already loaded, the field empty", async () => {
    api.getConjugationVerbs.mockResolvedValue({ data: { verbs: ["aller"], tenses: ["présent"] } });
    api.checkConjugation.mockResolvedValue({ data: { is_correct: true, correct_answer: "vont" } });
    const user = userEvent.setup();
    draw(<ConjugationInline />);
    await screen.findByText("aller");
    expect(screen.getByText("ils/elles")).toBeTruthy();
    await user.type(screen.getByRole("textbox"), "vont");
    await user.click(screen.getByRole("button", { name: /Valider|Vérifier/ }));
    await user.click(await screen.findByRole("button", { name: "Encore" }));
    expect(screen.getByRole("textbox").value).toBe("");
    expect(screen.getByRole("textbox").disabled).toBe(false);
    expect(screen.queryByRole("button", { name: "Encore" })).toBeNull();
    expect(api.getConjugationVerbs).toHaveBeenCalledTimes(1);
  });

  const flashcards = (...cards) => ({ data: { cards, count: cards.length, plan: { reviews: cards.length, new: 0, done: 0, finished: !cards.length } } });

  it("flashcards: today's cards one after the other, with the page's three ratings", async () => {
    api.getFlashcards.mockResolvedValue(flashcards(
      { id: 1, french: "la gare", english: "station" },
      { id: 2, french: "le pont", english: "bridge" },
    ));
    api.submitSRSReview.mockResolvedValue({});
    const user = userEvent.setup();
    draw(<FlashcardsInline />);
    await screen.findByText("la gare");
    expect(screen.queryByText("station")).toBeNull();
    await user.click(screen.getByRole("button", { name: "practice.srs.reveal" }));
    expect(screen.getByText("station")).toBeTruthy();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["practice.srs.again", "practice.srs.hard", "practice.srs.good"]);
    await user.click(screen.getByRole("button", { name: "practice.srs.hard" }));
    await screen.findByText("le pont");
    expect(screen.queryByText("bridge")).toBeNull();
    await user.click(screen.getByRole("button", { name: "practice.srs.reveal" }));
    api.getFlashcards.mockResolvedValue(flashcards());
    await user.click(screen.getByRole("button", { name: "practice.srs.good" }));
    expect(await screen.findByText("practice.srs.doneTitle")).toBeTruthy();
    const sent = api.submitSRSReview.mock.calls.map(([a]) => [a.cardId, a.rating, a.ref.length > 0]);
    expect(sent).toEqual([[1, "hard", true], [2, "good", true]]);
  });

  it("flashcards: nothing today, and cards that cannot load", async () => {
    api.getFlashcards.mockResolvedValue(flashcards());
    const { unmount } = draw(<FlashcardsInline />);
    expect(await screen.findByText("practice.srs.emptyTitle")).toBeTruthy();
    unmount();
    api.getFlashcards.mockRejectedValue(new Error("down"));
    draw(<FlashcardsInline />);
    expect(await screen.findByText("practice.srs.loadError")).toBeTruthy();
  });

  it("grammar topic: loading, then the topic", async () => {
    const release = held(api.getGrammarTopic);
    draw(<GrammarTopicInline config={{ slug: "subjonctif" }} />);
    expect(screen.getByText("Chargement…")).toBeTruthy();
    release({ data: { slug: "subjonctif", title: "Le subjonctif" } });
    expect(await screen.findByText("Le subjonctif")).toBeTruthy();
  });

  it("grammar topic: level, summary and examples as the server names them", async () => {
    api.getGrammarTopic.mockResolvedValue({ data: {
      slug: "passe-compose",
      title: "Le passé composé",
      cefr_level: "A2",
      summary: "Une action finie.",
      examples: [
        { phrase: "Forme inconnue" },
        "Texte seul",
        null,
        { fr: { text: "Objet" }, en: "Object" },
        { fr: "J'ai mangé.", en: "I ate." },
        { fr: "Il est parti.", en: { text: "He left." } },
        { fr: "Nous avons ri.", en: "We laughed." },
      ],
    } });
    draw(<GrammarTopicInline config={{ slug: "passe-compose" }} />);
    expect(await screen.findByText("A2")).toBeTruthy();
    expect(screen.getByText("Une action finie.")).toBeTruthy();
    expect(screen.getByText("J'ai mangé.").getAttribute("lang")).toBe("fr");
    expect(screen.getByText("I ate.").getAttribute("lang")).toBe("en");
    // An unknown shape takes no place, and an unknown translation is left out.
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(["J'ai mangé.I ate.", "Il est parti."]);
  });

  it("grammar topic: a learner of English reads the English first", async () => {
    auth.language = "en";
    api.getGrammarTopic.mockResolvedValue({ data: {
      slug: "present-perfect", title: "Present perfect", examples: [{ fr: "J'ai fini.", en: "I have finished." }],
    } });
    draw(<GrammarTopicInline config={{ slug: "present-perfect" }} />);
    expect((await screen.findByRole("listitem")).textContent).toBe("I have finished.J'ai fini.");
    expect(screen.getByText("J'ai fini.").getAttribute("lang")).toBe("fr");
  });

  it("grammar topic: examples that are not a list are left out", async () => {
    api.getGrammarTopic.mockResolvedValue({ data: { slug: "x", title: "Le futur", examples: { fr: "Je partirai." } } });
    draw(<GrammarTopicInline config={{ slug: "x" }} />);
    expect(await screen.findByText("Le futur")).toBeTruthy();
    expect(screen.queryByRole("listitem")).toBeNull();
  });

  it("dictation: the score, from the accuracy the server sends", async () => {
    api.startDictation.mockResolvedValue({ data: { audio_clip: { id: 5, audio_url: "/media/d.mp3" } } });
    api.checkDictation.mockResolvedValue({
      data: { correct: false, expected: "Le chat dort.", user_text: "Le chat dor.", accuracy: 0.82, feedback: "" },
    });
    const user = userEvent.setup();
    draw(<DictationInline />);
    await user.type(await screen.findByRole("textbox"), "Le chat dor.");
    await user.click(screen.getByRole("button", { name: "Valider" }));
    expect(await screen.findByText("82%")).toBeTruthy();
  });

  it("grammar topic: without a slug, the hint at once", () => {
    draw(<GrammarTopicInline />);
    expect(screen.getByText(/Pose une question plus précise/)).toBeTruthy();
    expect(api.getGrammarTopic).not.toHaveBeenCalled();
  });

  it("news widget: loading, then the article, and again for a new topic", async () => {
    const release = held(api.get);
    const block = (topic) => <MemoryRouter><FeatureWidgetBlock block={{ widget: "news", config: { topic } }} /></MemoryRouter>;
    const { rerender } = render(block("sports"));
    expect(screen.getByText("Chargement…")).toBeTruthy();
    release({ data: { results: { articles: [{ id: 1, title: "Du sport" }] } } });
    expect(await screen.findByText("Du sport")).toBeTruthy();
    const next = held(api.get);
    rerender(block("culture"));
    expect(screen.getByText("Chargement…")).toBeTruthy();
    next({ data: { results: { articles: [{ id: 2, title: "Au musée" }] } } });
    expect(await screen.findByText("Au musée")).toBeTruthy();
  });

  it("news widget: a late answer for the old topic changes nothing", async () => {
    const old = held(api.get);
    const next = held(api.get);
    const block = (topic) => <MemoryRouter><FeatureWidgetBlock block={{ widget: "news", config: { topic } }} /></MemoryRouter>;
    const { rerender } = render(block("sports"));
    rerender(block("culture"));
    next({ data: { results: { articles: [{ id: 2, title: "Au musée" }] } } });
    expect(await screen.findByText("Au musée")).toBeTruthy();
    old({ data: { results: { articles: [{ id: 1, title: "Du sport" }] } } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText("Chargement…")).toBeNull();
    expect(screen.getByText("Au musée")).toBeTruthy();
    expect(screen.queryByText("Du sport")).toBeNull();
  });

  it("news widget: a magazine article is not called today's news and says that an AI wrote it", async () => {
    const release = held(api.get);
    render(<MemoryRouter><FeatureWidgetBlock block={{ widget: "news", title: "Les actus du jour" }} /></MemoryRouter>);
    release({ data: { results: { articles: [{ id: 3, title: "Le mètre", topic: "science", is_magazine: true }] } } });
    expect(await screen.findByText("Le mètre")).toBeTruthy();
    expect(screen.getByText("Article de fond")).toBeTruthy();
    expect(screen.getByText(/Écrit par une IA/)).toBeTruthy();
    expect(screen.queryByText("Les actus du jour")).toBeNull();
  });
});
