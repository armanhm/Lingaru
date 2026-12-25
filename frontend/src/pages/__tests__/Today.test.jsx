import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import userEvent from "@testing-library/user-event";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "../../i18n";

const authValue = { user: { username: "camille", first_name: "Camille", target_language: "fr" } };
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authValue }));
const skyValue = { phase: "morning", livePhase: "morning", weather: "clear", dark: false };
vi.mock("../../contexts/SkyContext", () => ({ useSky: () => skyValue }));
vi.mock("../../api/gamification", () => ({ getStats: vi.fn() }));
vi.mock("../../api/progress", () => ({ getSRSDueCards: vi.fn(), saveWordToFlashcards: vi.fn() }));
vi.mock("../../api/content", async (importOriginal) => ({
  ...(await importOriginal()),
  getRandomVocabulary: vi.fn(),
}));
vi.mock("../../api/core", () => ({
  getToday: vi.fn(),
  getHome: vi.fn(),
  answerToday: vi.fn(),
  sendFeedback: vi.fn(),
  saveInterests: vi.fn(),
  getReviewSummary: vi.fn(),
  startReview: vi.fn(),
  listFollowUps: vi.fn(),
  askFollowUp: vi.fn(),
  getFollowUp: vi.fn(),
  answerFollowUp: vi.fn(),
  sendPractice: vi.fn(),
  getPractice: vi.fn(),
}));
vi.mock("../../components/AudioPlayButton", () => ({ default: () => null }));

import Today from "../Today";
import {
  getToday,
  getHome,
  answerToday,
  sendFeedback,
  saveInterests,
  getReviewSummary,
  listFollowUps,
  askFollowUp,
  sendPractice,
  getPractice,
  startReview,
} from "../../api/core";
import { getStats } from "../../api/gamification";
import { getSRSDueCards, saveWordToFlashcards } from "../../api/progress";
import { getRandomVocabulary } from "../../api/content";

const homeData = (over = {}) => ({
  date: "2026-12-01",
  daily_goal: {
    goal_minutes: 15,
    estimated_minutes: 0,
    activities_today: 0,
    goal_reached: false,
  },
  rhythm: {
    streak: 5,
    longest_streak: 12,
    srs_due: 6,
    core_review: { due: 0, next_due_at: null, has_practised: false, open_review_id: null },
    week_xp: 90,
    week_days: [
      { date: "2026-11-25", active: true, xp: 20 },
      { date: "2026-11-26", active: false, xp: 0 },
      { date: "2026-11-27", active: true, xp: 15 },
      { date: "2026-11-28", active: true, xp: 25 },
      { date: "2026-11-29", active: false, xp: 0 },
      { date: "2026-11-30", active: true, xp: 30 },
      { date: "2026-12-01", active: false, xp: 0 },
    ],
  },
  daily_pick: {
    kind: "word",
    point_key: "word:flaner",
    vocab_id: 1,
    headword: "flâner",
    meaning: "to stroll",
    pronunciation: "flɑ.ne",
    example: "J'aime flâner le soir.",
    source: "lesson",
    source_id: 4,
    reason: "at_your_level",
    saved_to_srs: false,
  },
  ...over,
});
const homeReply = (over) => ({ data: homeData(over) });

const session = (over = {}) => ({
  id: 7,
  date: "2026-12-01",
  status: "full",
  minutes: 6,
  article: {
    id: 1,
    title: "Le marché du matin",
    article_fr: "Le marché ouvre tôt.",
    article_en: "The market opens early.",
    key_vocabulary: [
      { fr: "le marché", en: "market" },
      { fr: "ouvrir" },
    ],
  },
  weather: {
    city: "Paris",
    condition: "rain",
    low: 4,
    high: 9,
    text_fr: "À Paris aujourd'hui, il pleut.",
    text_en: "In Paris today, it is raining.",
    words: [
      { fr: "la pluie", en: "rain" },
      { fr: "un parapluie", en: "an umbrella" },
      { fr: "il pleut", en: "it is raining" },
    ],
  },
  items: [
    { id: "q1", kind: "mcq", prompt: "Quel est le bon article ?", options: ["le", "la"], lang: "fr" },
    { id: "q2", kind: "true_false", prompt: "Le marché ouvre tard." },
    { id: "q3", kind: "short", prompt: "Écrivez : the sun" },
  ],
  examples: [{ fr: "Il pleut.", en: "It rains.", point: "" }],
  steps: ["Chose 2 of your recurring mistakes: a, b", "Wrote 3 questions"],
  answered: 0,
  total: 3,
  score: 0,
  targets: [],
  returning_mistakes: 2,
  ...over,
});
const reply = (over) => ({ data: session(over) });

function renderToday() {
  return render(
    <MemoryRouter initialEntries={["/today"]}>
      <Routes>
        <Route path="/today" element={<Today />} />
        <Route path="/today/review" element={<p>review page</p>} />
        <Route path="/dashboard" element={<p>dashboard page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(async () => {
  getToday.mockReset();
  getHome.mockReset();
  answerToday.mockReset();
  sendFeedback.mockReset();
  saveInterests.mockReset();
  localStorage.clear();
  getToday.mockResolvedValue(reply());
  getHome.mockResolvedValue(homeReply());
  getReviewSummary.mockReset();
  getReviewSummary.mockResolvedValue({
    data: { due: 0, next_due_at: null, has_practised: false, open_review_id: null },
  });
  listFollowUps.mockReset();
  listFollowUps.mockResolvedValue({ data: { followups: [], remaining: 10 } });
  authValue.user.target_language = "fr";
  authValue.user.first_name = "Camille";
  delete authValue.user.tcf_target_nclc;
  skyValue.phase = "morning";
  skyValue.livePhase = "morning";
  getStats.mockReset();
  getStats.mockResolvedValue({ data: { current_streak: 5 } });
  getSRSDueCards.mockReset();
  getSRSDueCards.mockResolvedValue({ data: { cards: [], count: 6 } });
  saveWordToFlashcards.mockReset();
  getRandomVocabulary.mockReset();
  getRandomVocabulary.mockResolvedValue({
    data: { french: "flâner", english: "to stroll", pronunciation: "flɑ.ne", example: "J'aime flâner le soir." },
  });
  sendPractice.mockReset();
  getPractice.mockReset();
  startReview.mockReset();
  await i18n.changeLanguage("en");
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Today", () => {
  it("links the report for a TCF learner", async () => {
    authValue.user.tcf_target_nclc = 7;
    renderToday();
    const link = await screen.findByRole("link", { name: "Your TCF report" });
    expect(link).toHaveAttribute("href", "/report");
  });

  // Ruling 16: the header sits straight on the sky, so its text uses only the
  // on-sky roles the contrast gate checks (fg, link-sky), never fg-2, fg-3 or
  // the accents.
  it("writes the header on the sky in the on-sky text roles only", async () => {
    authValue.user.tcf_target_nclc = 7;
    renderToday();
    const heading = await screen.findByRole("heading", { level: 1 });
    const header = heading.closest("header");
    expect(within(header).getByText("mardi 1 décembre 2026")).toHaveClass("text-fg");
    expect(within(header).getByText(/Paris/)).toHaveClass("text-fg");
    const offSky = /(^|\s)(text-fg-2|text-fg-3|text-accent|text-accent-strong)(\s|$)/;
    const wrong = [header, ...header.querySelectorAll("*")].filter((el) => offSky.test(el.getAttribute("class") || ""));
    expect(wrong.map((el) => el.outerHTML.slice(0, 80))).toEqual([]);
    expect(within(header).getByRole("link", { name: "Your TCF report" })).toHaveClass("text-link-sky");
  });

  it("does not link the report without a target", async () => {
    renderToday();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("link", { name: "Your TCF report" })).not.toBeInTheDocument();
  });

  it("renders article, weather, questions and steps", async () => {
    renderToday();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByText("mardi 1 décembre 2026")).toHaveAttribute("lang", "fr");
    expect(screen.getByRole("heading", { name: "Read" })).toBeInTheDocument();
    expect(screen.getByText("Le marché du matin")).toBeInTheDocument();
    expect(screen.getByText("Le marché ouvre tôt.")).toBeInTheDocument();
    expect(screen.getByText("market")).toBeInTheDocument();
    expect(screen.getByText("ouvrir")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "The weather" })).toBeInTheDocument();
    expect(screen.getByText("À Paris aujourd'hui, il pleut.")).toHaveAttribute("lang", "fr");
    expect(screen.getByText("un parapluie")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Practice" })).toBeInTheDocument();
    expect(screen.getByText("Quel est le bon article ?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "le" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "True" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "False" })).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Écrivez : the sun" })).toBeInTheDocument();
    // The examples wait until every question is answered.
    expect(screen.queryByText("Il pleut.")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Examples" })).not.toBeInTheDocument();
    // How the session was made waits, collapsed, at the end.
    const howMade = screen.getByRole("button", { name: "How this was made" });
    expect(howMade).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("Wrote 3 questions")).not.toBeVisible();
    expect(document.body.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it("omits duplicate minutes and review lines from the header, moving practice review into the Daily Goal widget", async () => {
    getHome.mockResolvedValue(
      homeReply({
        rhythm: {
          ...homeData().rhythm,
          core_review: { due: 8, next_due_at: null, has_practised: true, open_review_id: null },
        },
      }),
    );
    renderToday();
    const title = await screen.findByRole("heading", { level: 1 });
    const header = title.closest("header");
    expect(header).toContainElement(screen.getByText("Paris: Rain, 4 to 9 °C"));
    expect(within(header).queryByText(/minutes today/i)).not.toBeInTheDocument();
    expect(within(header).queryByText(/practice points due/i)).not.toBeInTheDocument();
    const goalCard = await screen.findByRole("region", { name: "Daily goal" });
    expect(within(goalCard).getByRole("button", { name: /8\s*practice due/ })).toBeInTheDocument();
  });

  it("asks for the session as opened, so only this page counts as opening it", async () => {
    renderToday();
    await screen.findByRole("heading", { level: 1 });
    expect(getToday).toHaveBeenCalledWith({ open: true });
  });

  it("shows True and False in English", async () => {
    renderToday();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByRole("button", { name: "True" })).toBeInTheDocument();
  });

  it("wraps the key words and the steps instead of truncating", async () => {
    getToday.mockResolvedValue(reply());
    renderToday();
    const words = await screen.findByRole("list", { name: "Key words" });
    const steps = screen.getByRole("list", { name: "How this was made", hidden: true });
    for (const list of [words, steps]) {
      for (const el of [list, ...list.querySelectorAll("*")]) {
        expect(el.className).not.toMatch(/truncate|text-ellipsis|overflow-hidden/);
      }
    }
    expect(within(words).getByText("le marché")).toHaveAttribute("lang", "fr");
  });

  it("shows a word's translation when the answer response reveals it", async () => {
    const user = userEvent.setup();
    getToday.mockResolvedValue(
      reply({ items: [{ id: "q1", kind: "short", prompt: "What does ouvrir mean?" }], total: 1 }),
    );
    answerToday.mockResolvedValue({
      data: {
        correct: true,
        expected: "to open",
        explanation: "",
        answered: 1,
        total: 1,
        score: 1,
        key_vocabulary: [
          { fr: "le marché", en: "market" },
          { fr: "ouvrir", en: "to open" },
        ],
      },
    });
    renderToday();
    await screen.findByRole("heading", { level: 1 });
    const words = screen.getByRole("list", { name: "Key words" });
    expect(within(words).queryByText("to open")).not.toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "What does ouvrir mean?" }), "to open");
    await user.click(screen.getByRole("button", { name: "Check" }));
    expect(await within(words).findByText("to open")).toBeInTheDocument();
  });

  it("puts the item's lang=fr on mcq options only, not on prompts, inputs, True or False", async () => {
    renderToday();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByText("Quel est le bon article ?")).not.toHaveAttribute("lang");
    expect(screen.getByRole("textbox", { name: "Écrivez : the sun" })).not.toHaveAttribute("lang");
    expect(screen.getByRole("button", { name: "True" }).closest("[lang]")).toBeNull();
    expect(screen.getByText("le", { selector: "span" })).toHaveAttribute("lang", "fr");
  });

  it("does not mark a short answer or True and False as French", async () => {
    getToday.mockResolvedValue(
      reply({
        answered: 2,
        items: [
          { id: "q2", kind: "true_false", prompt: "P", answer: { given: true, correct: false, expected: false, explanation: "" } },
          { id: "q3", kind: "short", prompt: "Translate: le soleil", answer: { given: "the moon", correct: false, expected: "the sun", explanation: "" } },
        ],
        total: 2,
      }),
    );
    renderToday();
    for (const text of ["True", "False", "the moon", "the sun"]) {
      const el = await screen.findByText(text, { selector: "s, span" });
      expect(el.closest("[lang]")?.getAttribute("lang")).not.toBe("fr");
    }
  });

  it("shows the examples once every question is answered", async () => {
    const user = userEvent.setup();
    getToday.mockResolvedValue(
      reply({ items: [{ id: "q1", kind: "mcq", prompt: "P1", options: ["a", "b"] }], total: 1 }),
    );
    answerToday.mockResolvedValue({
      data: { correct: true, expected: "a", explanation: "", answered: 1, total: 1, score: 1 },
    });
    renderToday();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByText("Il pleut.")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "a" }));
    expect(await screen.findByRole("heading", { name: "Examples" })).toBeInTheDocument();
    expect(screen.getByText("Il pleut.")).toBeInTheDocument();
  });

  it("shows the spelling the server sends with a right answer that missed its accents", async () => {
    const user = userEvent.setup();
    getToday.mockResolvedValue(reply({ items: [{ id: "q1", kind: "short", prompt: "Je ___ (recevoir)" }], total: 1 }));
    answerToday.mockResolvedValue({
      data: { correct: true, expected: "reçois", spelling: "reçois", explanation: "", answered: 1, total: 1, score: 1 },
    });
    renderToday();
    await screen.findByRole("heading", { level: 1 });
    await user.type(screen.getByRole("textbox", { name: "Je ___ (recevoir)" }), "recois{Enter}");
    expect((await screen.findByText("reçois")).closest("p")).toHaveTextContent("Good. With the accents: reçois.");
  });

  it("derives the counters from the items, whatever order the replies arrive in", async () => {
    const user = userEvent.setup();
    getToday.mockResolvedValue(
      reply({
        items: [
          { id: "q1", kind: "mcq", prompt: "P1", options: ["a", "b"] },
          { id: "q2", kind: "mcq", prompt: "P2", options: ["c", "d"] },
        ],
        total: 2,
      }),
    );
    // The second reply carries stale counters, as if it had been overtaken.
    answerToday
      .mockResolvedValueOnce({ data: { correct: true, expected: "a", explanation: "", answered: 1, total: 2, score: 1 } })
      .mockResolvedValueOnce({ data: { correct: false, expected: "c", explanation: "", answered: 1, total: 2, score: 0 } });
    renderToday();
    await user.click(await screen.findByRole("button", { name: "a" }));
    await user.click(await screen.findByRole("button", { name: "d" }));
    expect(await screen.findByText("2 of 2 answered, 1 right")).toBeInTheDocument();
    expect(screen.getByText("2/2")).toBeInTheDocument();
  });

  it("writes one temperature when low equals high", async () => {
    getToday.mockResolvedValue(reply({ weather: { ...session().weather, low: 6.6, high: 7.4 } }));
    renderToday();
    expect(await screen.findByText("Paris: Rain, 7 °C")).toBeInTheDocument();
  });

  it("hides the weather section when weather is null", async () => {
    getToday.mockResolvedValue(reply({ weather: null }));
    renderToday();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("heading", { name: "The weather" })).not.toBeInTheDocument();
  });

  it("answers an mcq and shows the correction", async () => {
    const user = userEvent.setup();
    answerToday.mockResolvedValue({
      data: { correct: false, expected: "la", explanation: "Marché is masculine, soleil too.", answered: 1, total: 3, score: 0 },
    });
    renderToday();
    await user.click(await screen.findByRole("button", { name: "le" }));
    expect(answerToday).toHaveBeenCalledWith(7, "q1", "le");
    const struck = await screen.findByText("le", { selector: "s" });
    expect(struck).toHaveClass("text-err");
    expect(screen.getByText("la", { selector: "span" })).toHaveClass("text-ok");
    expect(screen.getByText("Marché is masculine, soleil too.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "le" })).not.toBeInTheDocument();
  });

  it("sends a true_false answer as a boolean and shows Vrai or Faux", async () => {
    const user = userEvent.setup();
    answerToday.mockResolvedValue({
      data: { correct: true, expected: false, explanation: "", answered: 1, total: 3, score: 1 },
    });
    renderToday();
    await user.click(await screen.findByRole("button", { name: "False" }));
    expect(answerToday).toHaveBeenCalledWith(7, "q2", false);
    expect(await screen.findByText("Correct")).toBeInTheDocument();
  });

  it("moves focus to the answered block after answering", async () => {
    const user = userEvent.setup();
    answerToday.mockResolvedValue({
      data: { correct: true, expected: "le", explanation: "Bien.", answered: 1, total: 3, score: 1 },
    });
    renderToday();
    await user.click(await screen.findByRole("button", { name: "le" }));
    const block = (await screen.findByText("Correct")).closest("[tabindex='-1']");
    await waitFor(() => expect(document.activeElement).toBe(block));
  });

  it("returns focus to the alert after a failed save, and keeps the choices", async () => {
    const user = userEvent.setup();
    answerToday.mockRejectedValue(new Error("down"));
    renderToday();
    await user.click(await screen.findByRole("button", { name: "le" }));
    const alert = await screen.findByText("We could not save that answer. Try again.");
    await waitFor(() => expect(alert).toHaveFocus());
    expect(screen.getByRole("button", { name: "le" })).toBeEnabled();
  });

  it("has the score region before it is filled", async () => {
    renderToday();
    await screen.findByRole("heading", { level: 1 });
    const regions = screen.getAllByRole("status");
    expect(regions.some((r) => r.textContent === "")).toBe(true);
  });

  it("answers a short question by submit, and never sends a blank one", async () => {
    const user = userEvent.setup();
    answerToday.mockResolvedValue({
      data: { correct: true, expected: "le soleil", explanation: "", answered: 1, total: 3, score: 1 },
    });
    renderToday();
    const input = await screen.findByRole("textbox", { name: "Écrivez : the sun" });
    const submit = screen.getByRole("button", { name: "Check" });
    expect(submit).toBeDisabled();
    await user.type(input, "   ");
    expect(submit).toBeDisabled();
    await user.clear(input);
    await user.type(input, "le soleil");
    await user.click(submit);
    expect(answerToday).toHaveBeenCalledWith(7, "q3", "le soleil");
    expect(await screen.findByText("Correct")).toBeInTheDocument();
  });

  it("shows an answered item from the server", async () => {
    getToday.mockResolvedValue(
      reply({
        answered: 1,
        score: 0,
        items: [
          { id: "q2", kind: "true_false", prompt: "Le marché ouvre tard.", answer: { given: true, correct: false, expected: false, explanation: "Il ouvre tôt." } },
        ],
        total: 1,
      }),
    );
    renderToday();
    expect(await screen.findByText("True", { selector: "s" })).toBeInTheDocument();
    expect(screen.getByText("False", { selector: "span" })).toBeInTheDocument();
    expect(screen.getByText("Il ouvre tôt.")).toBeInTheDocument();
  });

  it("shows the score when all answered", async () => {
    getToday.mockResolvedValue(
      reply({
        answered: 2,
        total: 2,
        score: 1,
        items: [
          { id: "q1", kind: "mcq", prompt: "P1", options: ["a", "b"], answer: { given: "a", correct: true, expected: "a", explanation: "" } },
          { id: "q2", kind: "short", prompt: "P2", answer: { given: "x", correct: false, expected: "y", explanation: "" } },
        ],
      }),
    );
    renderToday();
    expect(await screen.findByText("2 of 2 answered, 1 right")).toBeInTheDocument();
  });

  it("error shows Retry and retry focuses the title", async () => {
    const user = userEvent.setup();
    getToday.mockRejectedValueOnce(new Error("boom"));
    renderToday();
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not load today's session.");
    await user.click(screen.getByRole("button", { name: "Retry" }));
    const title = await screen.findByRole("heading", { level: 1, name: /Camille/ });
    await waitFor(() => expect(title).toHaveFocus());
    expect(getToday).toHaveBeenCalledTimes(2);
  });

  it("is a status while loading", () => {
    getToday.mockReturnValue(new Promise(() => {}));
    renderToday();
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("no longer redirects learners of English", async () => {
    authValue.user.target_language = "en";
    renderToday();
    expect(await screen.findByText("Here is your day.")).toBeInTheDocument();
    expect(screen.queryByText("dashboard page")).not.toBeInTheDocument();
    expect(getToday).not.toHaveBeenCalled();
  });
});

// Eight questions, the most a session holds; `answered` of them (from the
// first) come back answered, as when the session reopens.
function eight(answered = 0) {
  return Array.from({ length: 8 }, (_, i) => ({
    id: `q${i + 1}`,
    kind: "mcq",
    prompt: `Question ${i + 1} ?`,
    options: [`oui ${i + 1}`, `non ${i + 1}`],
    lang: "fr",
    ...(i < answered
      ? { answer: { given: `oui ${i + 1}`, correct: true, expected: `oui ${i + 1}`, explanation: `Pourquoi ${i + 1}.` } }
      : {}),
  }));
}
const question = (n) => screen.getByText(`Question ${n} ?`).closest("li");
const practiceList = () => screen.getByRole("list", { name: "Practice" });

describe("Today's practice panel shows a part, and the rest on demand", () => {
  it("shows the first three questions not yet answered, and a way to all eight", async () => {
    getToday.mockResolvedValue(reply({ items: eight(0), total: 8 }));
    renderToday();
    await screen.findByText("Question 1 ?");
    for (const n of [1, 2, 3]) expect(question(n)).not.toHaveAttribute("hidden");
    for (const n of [4, 5, 6, 7, 8]) expect(question(n)).toHaveAttribute("hidden");
    const all = screen.getByRole("button", { name: "Show all 8 questions" });
    expect(all).toHaveAttribute("aria-expanded", "false");
    expect(all).toHaveAttribute("aria-controls", practiceList().id);
    // Nothing is answered yet: no fold line.
    expect(screen.queryByText(/answered$/)).toBeNull();
  });

  it("opens all eight, and closes again", async () => {
    const user = userEvent.setup();
    getToday.mockResolvedValue(reply({ items: eight(0), total: 8 }));
    renderToday();
    await user.click(await screen.findByRole("button", { name: "Show all 8 questions" }));
    for (let n = 1; n <= 8; n++) expect(question(n)).not.toHaveAttribute("hidden");
    const less = screen.getByRole("button", { name: "Show less" });
    expect(less).toHaveAttribute("aria-expanded", "true");
    await user.click(less);
    expect(question(8)).toHaveAttribute("hidden");
    expect(screen.getByRole("button", { name: "Show all 8 questions" })).toHaveFocus();
  });

  it("folds the questions answered before into one quiet line, with Show", async () => {
    const user = userEvent.setup();
    getToday.mockResolvedValue(reply({ items: eight(5), total: 8 }));
    renderToday();
    await screen.findByText("Question 6 ?");
    for (const n of [1, 2, 3, 4, 5]) expect(question(n)).toHaveAttribute("hidden");
    for (const n of [6, 7, 8]) expect(question(n)).not.toHaveAttribute("hidden");
    expect(screen.getByText("5 answered")).toBeInTheDocument();
    // Every question left shows, so there is no "Show all".
    expect(screen.queryByRole("button", { name: /Show all/ })).toBeNull();
    const show = screen.getByRole("button", { name: "Show the 5 answered questions" });
    expect(show).toHaveTextContent(/^Show$/);
    expect(show).toHaveAttribute("aria-expanded", "false");
    expect(show).toHaveAttribute("aria-controls", practiceList().id);
    await user.click(show);
    for (let n = 1; n <= 8; n++) expect(question(n)).not.toHaveAttribute("hidden");
    const hide = screen.getByRole("button", { name: "Hide the 5 answered questions" });
    expect(hide).toHaveAttribute("aria-expanded", "true");
    expect(hide).toHaveFocus();
    await user.click(hide);
    expect(question(1)).toHaveAttribute("hidden");
  });

  it("keeps a question answered on this visit in view, with focus on its correction, and brings the next one in", async () => {
    const user = userEvent.setup();
    getToday.mockResolvedValue(reply({ items: eight(0), total: 8 }));
    answerToday.mockResolvedValue({ data: { correct: true, expected: "oui 1", explanation: "Bien.", answered: 1, total: 8, score: 1 } });
    renderToday();
    await user.click(await screen.findByRole("button", { name: "oui 1" }));
    const block = (await screen.findByText("Bien.")).closest("[tabindex='-1']");
    await waitFor(() => expect(block).toHaveFocus());
    expect(question(1)).not.toHaveAttribute("hidden");
    // Still three to answer in view: the fourth comes in.
    for (const n of [2, 3, 4]) expect(question(n)).not.toHaveAttribute("hidden");
    expect(question(5)).toHaveAttribute("hidden");
    expect(screen.getByText("1/8")).toBeInTheDocument();
    // Answered on this visit, it is not folded away under the learner.
    expect(screen.queryByText("1 answered")).toBeNull();
  });

  it("never hides the question that has focus", async () => {
    const user = userEvent.setup();
    getToday.mockResolvedValue(reply({ items: eight(5), total: 8 }));
    renderToday();
    await user.click(await screen.findByRole("button", { name: "Show the 5 answered questions" }));
    const notUseful = within(question(2)).getByRole("button", { name: "Not useful" });
    notUseful.focus();
    // The fold closes without taking focus (a click that does not move it).
    fireEvent.click(screen.getByRole("button", { name: "Hide the 5 answered questions" }));
    expect(question(2)).not.toHaveAttribute("hidden");
    expect(question(1)).toHaveAttribute("hidden");
    expect(notUseful).toHaveFocus();
  });

  it("a finished session folds its questions and shows the end as before", async () => {
    getToday.mockResolvedValue(reply({ items: eight(8), total: 8 }));
    renderToday();
    expect(await screen.findByText("8 answered")).toBeInTheDocument();
    for (let n = 1; n <= 8; n++) expect(question(n)).toHaveAttribute("hidden");
    expect(screen.getByText("8 of 8 answered, 8 right")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Examples" })).toBeInTheDocument();
  });

  it("says it in French, with tu", async () => {
    await i18n.changeLanguage("fr");
    getToday.mockResolvedValue(reply({ items: eight(2), total: 8 }));
    renderToday();
    expect(await screen.findByRole("button", { name: "Afficher les 8 questions" })).toBeInTheDocument();
    expect(screen.getByText("2 réponses données")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Afficher tes 2 réponses" })).toHaveTextContent(/^Afficher$/);
  });
});

describe("Today's long panels show a part, and the rest on demand", () => {
  // jsdom lays nothing out: a clamped block says its content is tall.
  let restore = () => {};
  function tall(content = 900, clamp = 384) {
    const define = (name, get) => Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get });
    define("scrollHeight", function () {
      return this.hasAttribute("data-expandable-clamp") ? content : 0;
    });
    // The probe that turns the clamp's CSS length into pixels.
    define("offsetHeight", function () {
      return this.hasAttribute("data-expandable-probe") ? clamp : 0;
    });
    restore = () => {
      delete HTMLElement.prototype.scrollHeight;
      delete HTMLElement.prototype.offsetHeight;
    };
  }
  afterEach(() => restore());

  it("a short article and examples stay whole, with no toggle", async () => {
    getToday.mockResolvedValue(reply({ items: answeredItems(3) }));
    renderToday();
    const read = (await screen.findByRole("heading", { name: "Read" })).closest("section");
    expect(within(read).queryByRole("button", { name: "Show more" })).toBeNull();
    const examples = screen.getByRole("heading", { name: "Examples" }).closest("section");
    expect(within(examples).queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("a long article body is clamped with a soft edge, and opens on demand", async () => {
    tall();
    const user = userEvent.setup();
    getToday.mockResolvedValue(reply({ items: answeredItems(3) }));
    renderToday();
    const read = (await screen.findByRole("heading", { name: "Read" })).closest("section");
    const more = within(read).getByRole("button", { name: "Show more" });
    const clamp = document.getElementById(more.getAttribute("aria-controls"));
    expect(clamp).toContainElement(within(read).getByText("Le marché ouvre tôt."));
    expect(clamp.className).toMatch(/mask-/);
    // The title, the key words and the Ask panel stay outside the clamp.
    expect(clamp).not.toContainElement(within(read).getByText("Le marché du matin"));
    expect(clamp).not.toContainElement(within(read).getByText("market"));
    await user.click(more);
    expect(more).toHaveAttribute("aria-expanded", "true");
    expect(more).toHaveAccessibleName("Show less");
    expect(clamp.className).not.toMatch(/mask-/);
    // A long list of examples is clamped the same way.
    const examples = screen.getByRole("heading", { name: "Examples" }).closest("section");
    expect(within(examples).getByRole("button", { name: "Show more" })).toHaveAttribute("aria-expanded", "false");
  });
});

describe("Today shows the work", () => {
  const fourSteps = [
    "Chose 2 to practise: a, b",
    "Added a trap: actuellement means currently",
    "Picked an article about sport",
    "Wrote 3 questions",
  ];

  it("keeps how the session was made collapsed at the end, and writes the steps in the first time a session opens", async () => {
    const user = userEvent.setup();
    getToday.mockResolvedValue(
      reply({ steps: fourSteps, practice: [{ id: "w1", kind: "write", prompt: "Écris trois phrases.", answer: null }] }),
    );
    const first = renderToday();
    const toggle = await screen.findByRole("button", { name: "How this was made" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("list", { name: "How this was made" })).not.toBeInTheDocument();
    // Nothing of it near the top: it follows the questions and the writing.
    const write = screen.getByRole("region", { name: "Write" });
    expect(write.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText("Made for you")).not.toBeInTheDocument();

    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const list = screen.getByRole("list", { name: "How this was made" });
    expect(toggle).toHaveAttribute("aria-controls", list.parentElement.id);
    const lines = within(list).getAllByRole("listitem");
    expect(lines).toHaveLength(4);
    lines.forEach((li, i) => {
      expect(li).toHaveTextContent(fourSteps[i]);
      expect(li).toHaveClass("motion-pen");
      expect(li.style.getPropertyValue("--motion-delay")).toBe(`${i * 90}ms`);
    });
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("list", { name: "How this was made" })).not.toBeInTheDocument();
    // Opened again on the same visit: the steps are there at once, not written in again.
    await user.click(toggle);
    for (const li of within(screen.getByRole("list", { name: "How this was made" })).getAllByRole("listitem")) {
      expect(li).not.toHaveClass("motion-pen");
    }
    first.unmount();

    renderToday();
    await user.click(await screen.findByRole("button", { name: "How this was made" }));
    for (const li of within(screen.getByRole("list", { name: "How this was made" })).getAllByRole("listitem")) {
      expect(li).not.toHaveClass("motion-pen");
    }
  });

  it("writes the steps in on the first opening, even on a later visit", async () => {
    const user = userEvent.setup();
    // A visit that never opens them.
    const first = renderToday();
    await screen.findByRole("button", { name: "How this was made" });
    first.unmount();
    // The next visit opens them: they are written in, once.
    const second = renderToday();
    await user.click(await screen.findByRole("button", { name: "How this was made" }));
    expect(within(screen.getByRole("list", { name: "How this was made" })).getAllByRole("listitem")[0]).toHaveClass(
      "motion-pen",
    );
    second.unmount();
    renderToday();
    await user.click(await screen.findByRole("button", { name: "How this was made" }));
    expect(within(screen.getByRole("list", { name: "How this was made" })).getAllByRole("listitem")[0]).not.toHaveClass(
      "motion-pen",
    );
  });

  it("writes the steps in again for the next session", async () => {
    const user = userEvent.setup();
    const first = renderToday();
    await screen.findByRole("button", { name: "How this was made" });
    first.unmount();
    getToday.mockResolvedValue(reply({ id: 8 }));
    renderToday();
    await user.click(await screen.findByRole("button", { name: "How this was made" }));
    const made = screen.getByRole("list", { name: "How this was made" });
    expect(within(made).getAllByRole("listitem")[0]).toHaveClass("motion-pen");
  });

  it("has no steps block when the session has no steps", async () => {
    getToday.mockResolvedValue(reply({ steps: [] }));
    renderToday();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: "How this was made" })).not.toBeInTheDocument();
  });

  it("brings the questions in one after another", async () => {
    renderToday();
    const practice = await screen.findByRole("list", { name: "Practice" });
    const questions = within(practice).getAllByRole("listitem");
    expect(questions).toHaveLength(3);
    questions.forEach((li, i) => {
      expect(li).toHaveClass("motion-rise");
      expect(li.style.getPropertyValue("--motion-delay")).toBe(`${i * 60}ms`);
    });
  });

  it("marks an answer given now with the pen, but not one stored before", async () => {
    const user = userEvent.setup();
    getToday.mockResolvedValue(
      reply({
        items: [
          { id: "q1", kind: "mcq", prompt: "P1", options: ["a", "b"], answer: { given: "b", correct: false, expected: "a", explanation: "Stored." } },
          { id: "q2", kind: "mcq", prompt: "P2", options: ["c", "d"] },
        ],
        total: 2,
      }),
    );
    answerToday.mockResolvedValue({
      data: {
        correct: false,
        expected: "c",
        explanation: "Actually is en fait.",
        trap_title: "actuellement means currently",
        answered: 2,
        total: 2,
        score: 0,
      },
    });
    renderToday();
    expect(await screen.findByText("b", { selector: "s" })).not.toHaveClass("motion-strike");
    expect(screen.getByText("Stored.").closest(".motion-unfold")).toBeNull();
    await user.click(screen.getByRole("button", { name: "d" }));
    expect(await screen.findByText("d", { selector: "s" })).toHaveClass("motion-strike");
    expect(screen.getByText("Actually is en fait.").closest(".motion-unfold")).not.toBeNull();
    expect(screen.getByText("actuellement means currently")).toBeInTheDocument();
    expect(screen.getByText("b", { selector: "s" })).not.toHaveClass("motion-strike");
  });

  it("writes the end line in only when the last question is answered on this visit", async () => {
    const user = userEvent.setup();
    getToday.mockResolvedValue(
      reply({
        items: [
          { id: "q1", kind: "mcq", prompt: "P1", options: ["a", "b"] },
          { id: "q2", kind: "mcq", prompt: "P2", options: ["c", "d"] },
        ],
        total: 2,
      }),
    );
    answerToday
      .mockResolvedValueOnce({ data: { correct: true, expected: "a", explanation: "", answered: 1, total: 2, score: 1 } })
      .mockResolvedValueOnce({ data: { correct: true, expected: "c", explanation: "", answered: 2, total: 2, score: 2 } });
    renderToday();
    await user.click(await screen.findByRole("button", { name: "a" }));
    await screen.findByText("1/2");
    const status = () => screen.getAllByRole("status").find((r) => r.matches("p.font-editorial"));
    expect(status()).not.toHaveClass("motion-pen");
    await user.click(screen.getByRole("button", { name: "c" }));
    const line = await screen.findByText("2 of 2 answered, 2 right");
    expect(line).toHaveClass("motion-pen");
  });

  it("shows the end line of a session finished earlier at once", async () => {
    getToday.mockResolvedValue(
      reply({
        items: [
          { id: "q1", kind: "mcq", prompt: "P1", options: ["a", "b"], answer: { given: "a", correct: true, expected: "a", explanation: "" } },
        ],
        total: 1,
      }),
    );
    renderToday();
    expect(await screen.findByText("1 of 1 answered, 1 right")).not.toHaveClass("motion-pen");
  });
});

const answeredItems = (n) => [
  { id: "q1", kind: "mcq", prompt: "P1", options: ["le", "la"], answer: { given: "le", correct: true, expected: "le", explanation: "" } },
  { id: "q2", kind: "true_false", prompt: "P2", answer: { given: true, correct: false, expected: false, explanation: "" } },
  { id: "q3", kind: "short", prompt: "P3", ...(n > 2 ? { answer: { given: "x", correct: true, expected: "x", explanation: "" } } : {}) },
];
const fb = (over) => ({ not_useful: [], rating: null, less_topic: false, ...over });
// Questions answered before this visit fold into one line: open it first.
const showAnswered = async (n) =>
  userEvent.click(await screen.findByRole("button", { name: `Show the ${n} answered questions` }));

describe("Today feedback and interests", () => {
  it("interests card shows when not set, saves picks and disappears", async () => {
    getToday.mockResolvedValue(reply({ interests_set: false, feedback: fb() }));
    saveInterests.mockResolvedValue({ data: { set: true, topics: [] } });
    renderToday();
    await screen.findByText("What do you like to read?");
    await userEvent.click(screen.getByRole("button", { name: "Culture" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(screen.queryByText("What do you like to read?")).not.toBeInTheDocument(),
    );
    expect(saveInterests).toHaveBeenCalledWith({ picked: ["culture"] });
  });

  it("asks for interests in a slim strip at the top of the session: one glass row, the topics in one scrolling row", async () => {
    getToday.mockResolvedValue(reply({ interests_set: false, feedback: fb() }));
    renderToday();
    const strip = await screen.findByRole("region", { name: "What do you like to read?" });
    expect(strip).toHaveClass("glass");
    const topics = within(strip).getByRole("group", { name: "Topics" });
    expect(topics).toHaveClass("w-max");
    expect(topics.parentElement).toHaveClass("overflow-x-auto");
    expect(within(strip).getByRole("button", { name: "Save" })).toBeInTheDocument();
    expect(within(strip).getByRole("button", { name: "Skip" })).toBeInTheDocument();
    // In the session column, before the article; not in the header or the rail.
    expect(strip.closest("header")).toBeNull();
    expect(strip.closest("aside")).toBeNull();
    const read = screen.getByRole("region", { name: "Read" });
    expect(strip.compareDocumentPosition(read) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(strip.parentElement).toBe(read.parentElement);
  });

  it("does not show the card once interests are set", async () => {
    getToday.mockResolvedValue(reply({ interests_set: true, feedback: fb() }));
    renderToday();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByText("What do you like to read?")).not.toBeInTheDocument();
  });

  it("skip hides the card", async () => {
    getToday.mockResolvedValue(reply({ interests_set: false, feedback: fb() }));
    saveInterests.mockResolvedValue({ data: { set: true, topics: [] } });
    renderToday();
    await userEvent.click(await screen.findByRole("button", { name: "Skip" }));
    await waitFor(() =>
      expect(screen.queryByText("What do you like to read?")).not.toBeInTheDocument(),
    );
    expect(saveInterests).toHaveBeenCalledWith({ skip: true });
  });

  it("not useful toggles and undoes, only on answered questions", async () => {
    getToday.mockResolvedValue(reply({ items: answeredItems(2), feedback: fb(), interests_set: true }));
    sendFeedback
      .mockResolvedValueOnce({ data: fb({ not_useful: ["q1"] }) })
      .mockResolvedValueOnce({ data: fb() });
    renderToday();
    await showAnswered(2);
    const links = await screen.findAllByRole("button", { name: "Not useful" });
    expect(links).toHaveLength(2);
    await userEvent.click(links[0]);
    expect(sendFeedback).toHaveBeenLastCalledWith(7, "not_useful", { item_id: "q1", value: true });
    expect(await screen.findByText("Marked not useful")).toBeInTheDocument();
    const undo = screen.getByRole("button", { name: "Undo: Marked not useful" });
    expect(undo).toHaveAccessibleDescription("P1");
    expect(undo).toHaveFocus();
    await userEvent.click(undo);
    expect(sendFeedback).toHaveBeenLastCalledWith(7, "not_useful", { item_id: "q1", value: false });
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Not useful" })).toHaveLength(2));
    expect(screen.queryByText("Marked not useful")).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Not useful" })[0]).toHaveFocus();
  });

  it("less of this topic toggles and undoes", async () => {
    getToday.mockResolvedValue(
      reply({
        article: { ...session().article, topic: "sports" },
        feedback: fb(),
        interests_set: true,
      }),
    );
    sendFeedback
      .mockResolvedValueOnce({ data: fb({ less_topic: true }) })
      .mockResolvedValueOnce({ data: fb() });
    renderToday();
    await userEvent.click(await screen.findByRole("button", { name: "Less of this topic" }));
    expect(sendFeedback).toHaveBeenLastCalledWith(7, "less_topic", { value: true });
    expect(await screen.findByText("We will show fewer articles about sport")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Undo: We will show fewer articles about sport" }));
    expect(sendFeedback).toHaveBeenLastCalledWith(7, "less_topic", { value: false });
    expect(await screen.findByRole("button", { name: "Less of this topic" })).toBeInTheDocument();
  });

  it("hides less of this topic for misc or blank topics", async () => {
    for (const topic of ["misc", ""]) {
      getToday.mockResolvedValue(
        reply({ article: { ...session().article, topic }, feedback: fb(), interests_set: true }),
      );
      const { unmount } = renderToday();
      await screen.findByRole("heading", { level: 1 });
      expect(screen.queryByRole("button", { name: "Less of this topic" })).not.toBeInTheDocument();
      unmount();
    }
  });

  it("rating row appears only when every question is answered and toggles", async () => {
    getToday.mockResolvedValue(reply({ items: answeredItems(2), feedback: fb(), interests_set: true }));
    renderToday();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByText("This session was:")).not.toBeInTheDocument();
  });

  it("rating toggles from the response once all are answered", async () => {
    getToday.mockResolvedValue(reply({ items: answeredItems(3), feedback: fb(), interests_set: true }));
    sendFeedback
      .mockResolvedValueOnce({ data: fb({ rating: "too_hard" }) })
      .mockResolvedValueOnce({ data: fb() });
    renderToday();
    const hard = await screen.findByRole("button", { name: "too hard" });
    await userEvent.click(hard);
    expect(sendFeedback).toHaveBeenLastCalledWith(7, "rating", { value: "too_hard" });
    await waitFor(() => expect(hard).toHaveAttribute("aria-pressed", "true"));
    await userEvent.click(hard);
    expect(sendFeedback).toHaveBeenLastCalledWith(7, "rating", { value: null });
    await waitFor(() => expect(hard).toHaveAttribute("aria-pressed", "false"));
  });

  it("failed feedback shows an alert and keeps state", async () => {
    getToday.mockResolvedValue(reply({ items: answeredItems(2), feedback: fb(), interests_set: true }));
    sendFeedback.mockRejectedValue(new Error("x"));
    renderToday();
    await showAnswered(2);
    const links = await screen.findAllByRole("button", { name: "Not useful" });
    await userEvent.click(links[0]);
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not save that. Try again.");
    expect(screen.getAllByRole("button", { name: "Not useful" })).toHaveLength(2);
    expect(screen.queryByText("Marked not useful")).not.toBeInTheDocument();
  });

  it("speaks French in the French interface", async () => {
    await i18n.changeLanguage("fr");
    getToday.mockResolvedValue(
      reply({
        items: answeredItems(3),
        article: { ...session().article, topic: "sports" },
        feedback: fb({ not_useful: ["q1"], less_topic: true }),
        interests_set: true,
      }),
    );
    renderToday();
    expect(await screen.findByText("Marqué comme pas utile")).toBeInTheDocument();
    expect(screen.getByText("Nous montrerons moins d'articles sur le sport")).toBeInTheDocument();
    expect(screen.getByText("Cette séance était :")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "à mon niveau" })).toBeInTheDocument();
  });

  it("writes the topic correctly mid-sentence in French, elided before a vowel", async () => {
    await i18n.changeLanguage("fr");
    const lines = {
      economy: "Nous montrerons moins d'articles sur l'économie",
      environ: "Nous montrerons moins d'articles sur l'environnement",
      politics: "Nous montrerons moins d'articles sur la politique",
    };
    for (const [topic, line] of Object.entries(lines)) {
      getToday.mockResolvedValue(
        reply({
          article: { ...session().article, topic },
          feedback: fb({ less_topic: true }),
          interests_set: true,
        }),
      );
      const { unmount } = renderToday();
      expect(await screen.findByText(line)).toBeInTheDocument();
      unmount();
    }
  });

  it("learners of English never see these controls", async () => {
    authValue.user.target_language = "en";
    renderToday();
    expect(await screen.findByText("Here is your day.")).toBeInTheDocument();
    expect(screen.queryByText("What do you like to read?")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Not useful" })).not.toBeInTheDocument();
    expect(sendFeedback).not.toHaveBeenCalled();
  });

  it("moves focus to the title when the interests card closes", async () => {
    getToday.mockResolvedValue(reply({ interests_set: false, feedback: fb() }));
    saveInterests.mockResolvedValue({ data: { set: true, topics: [] } });
    renderToday();
    await userEvent.click(await screen.findByRole("button", { name: "Skip" }));
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveFocus());
  });

  it("two quick rating presses send one request", async () => {
    getToday.mockResolvedValue(reply({ items: answeredItems(3), feedback: fb(), interests_set: true }));
    let resolve;
    sendFeedback.mockReturnValue(new Promise((r) => { resolve = r; }));
    renderToday();
    const hard = await screen.findByRole("button", { name: "too hard" });
    await userEvent.click(hard);
    await userEvent.click(hard);
    expect(sendFeedback).toHaveBeenCalledTimes(1);
    resolve({ data: fb({ rating: "too_hard" }) });
    await waitFor(() => expect(hard).toHaveAttribute("aria-pressed", "true"));
    expect(hard).toHaveFocus();
  });

  it("serialises feedback so the last response sent is the last applied", async () => {
    getToday.mockResolvedValue(reply({ items: answeredItems(2), feedback: fb(), interests_set: true }));
    const resolvers = [];
    sendFeedback.mockImplementation(() => new Promise((r) => resolvers.push(r)));
    renderToday();
    await showAnswered(2);
    const links = await screen.findAllByRole("button", { name: "Not useful" });
    await userEvent.click(links[0]);
    await userEvent.click(links[1]);
    expect(sendFeedback).toHaveBeenCalledTimes(1);
    resolvers[0]({ data: fb({ not_useful: ["q1"] }) });
    await waitFor(() => expect(sendFeedback).toHaveBeenCalledTimes(2));
    resolvers[1]({ data: fb({ not_useful: ["q1", "q2"] }) });
    await waitFor(() => expect(screen.getAllByText("Marked not useful")).toHaveLength(2));
  });
});

const followUp = (over = {}) => ({
  id: 1,
  item_id: "q1",
  kind: "ask",
  question: "Why le?",
  hint: true,
  status: "done",
  steps: [],
  answer: "Marché is masculine.",
  blocks: [],
  practice: [],
  remaining: 6,
  ...over,
});

describe("Today follow-ups", () => {
  it("has an Ask panel under each question and one under the text", async () => {
    renderToday();
    const practice = await screen.findByRole("list", { name: "Practice" });
    expect(listFollowUps).toHaveBeenCalledWith("daily", 7);
    // The follow-ups arrive in their own update; wait for the buttons.
    expect(await within(practice).findAllByRole("button", { name: "Ask" })).toHaveLength(3);
    const read = screen.getByRole("region", { name: "Read" });
    expect(within(read).getAllByRole("button", { name: "Ask" })).toHaveLength(1);
    expect(screen.getAllByRole("button", { name: "Ask" })).toHaveLength(4);
    expect(within(practice).getAllByRole("button", { name: "Ask" })[0]).toHaveAccessibleDescription(
      "Quel est le bon article ?",
    );
  });

  it("puts the text panel under the weather when there is no article", async () => {
    getToday.mockResolvedValue(reply({ article: null }));
    renderToday();
    const weather = await screen.findByRole("region", { name: "The weather" });
    expect(within(weather).getAllByRole("button", { name: "Ask" })).toHaveLength(1);
  });

  it("gives each anchor its own earlier threads", async () => {
    listFollowUps.mockResolvedValue({
      data: {
        followups: [
          followUp(),
          followUp({ id: 2, item_id: null, question: "What does tôt mean?" }),
          followUp({ id: 3, question: "Simpler please" }),
        ],
        remaining: 6,
      },
    });
    renderToday();
    const practice = await screen.findByRole("list", { name: "Practice" });
    const first = within(practice).getAllByRole("listitem")[0];
    expect(await within(first).findByText("2 questions asked")).toBeInTheDocument();
    const read = screen.getByRole("region", { name: "Read" });
    expect(within(read).getByText("1 question asked")).toBeInTheDocument();
    expect(within(read).getByText(/What does tôt mean\?/)).toBeInTheDocument();
  });

  it("drops the hint notice once the question is answered", async () => {
    const user = userEvent.setup();
    answerToday.mockResolvedValue({
      data: { correct: true, expected: "le", explanation: "", answered: 1, total: 3, score: 1, helped: false },
    });
    renderToday();
    const practice = await screen.findByRole("list", { name: "Practice" });
    await user.click(within(practice).getAllByRole("button", { name: "Ask" })[0]);
    expect(screen.getByText(/you have not answered yet/)).toBeInTheDocument();
    expect(await screen.findByText("10 of 10 questions left today")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "le" }));
    await waitFor(() => expect(screen.queryByText(/you have not answered yet/)).not.toBeInTheDocument());
  });

  it("keeps one count of questions left for every panel", async () => {
    const user = userEvent.setup();
    askFollowUp.mockResolvedValue({ data: followUp({ id: 9, remaining: 9 }) });
    renderToday();
    const practice = await screen.findByRole("list", { name: "Practice" });
    const [first, second] = within(practice).getAllByRole("listitem");
    await user.click(within(first).getByRole("button", { name: "Ask" }));
    await user.type(within(first).getByRole("textbox"), "Why le?");
    await user.click(within(first).getByRole("button", { name: "Ask" }));
    expect(await within(first).findByText("Marché is masculine.")).toBeInTheDocument();
    await user.click(within(second).getByRole("button", { name: "Ask" }));
    expect(within(second).getByText("9 of 10 questions left today")).toBeInTheDocument();
  });

  it("shows right answers given with help apart in the end line", async () => {
    const user = userEvent.setup();
    getToday.mockResolvedValue(
      reply({
        items: [
          { id: "q1", kind: "mcq", prompt: "P1", options: ["a", "b"] },
          { id: "q2", kind: "mcq", prompt: "P2", options: ["c", "d"], answer: { given: "c", correct: true, expected: "c", explanation: "", helped: false } },
        ],
        total: 2,
      }),
    );
    answerToday.mockResolvedValue({
      data: { correct: true, expected: "a", explanation: "", answered: 2, total: 2, score: 2, helped: true, helped_right: 1 },
    });
    renderToday();
    await user.click(await screen.findByRole("button", { name: "a" }));
    expect(await screen.findByText("2 of 2 answered, 2 right, 1 with help")).toBeInTheDocument();
  });

  it("shows a stored answer with help apart when the session reopens", async () => {
    getToday.mockResolvedValue(
      reply({
        items: [
          { id: "q1", kind: "mcq", prompt: "P1", options: ["a", "b"], answer: { given: "a", correct: true, expected: "a", explanation: "", helped: true } },
        ],
        total: 1,
      }),
    );
    renderToday();
    expect(await screen.findByText("1 of 1 answered, 1 right, 1 with help")).toBeInTheDocument();
  });
});

describe("Today on the sky", () => {
  // Only Date is faked, so user events and promises run as usual.
  const at = (hour, minute = 0) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 1, hour, minute));
  };
  const answered = (given = "le") => ({ given, correct: true, expected: given, explanation: "" });
  const allAnswered = () => session().items.map((it) => ({ ...it, answer: answered() }));
  const writeOpen = { id: "w1", kind: "write", prompt: "Écris trois phrases sur ton quartier.", answer: null };
  const writeSent = { ...writeOpen, answer: { id: 31, status: "pending", given: "Mon quartier est calme.", mark: null } };
  const title = () => screen.findByRole("heading", { level: 1 });

  it("greets by time and progress", async () => {
    at(9);
    const first = renderToday();
    expect(await title()).toHaveTextContent("Good morning, Camille");
    first.unmount();

    getToday.mockResolvedValue(reply({ items: [{ ...session().items[0], answer: answered() }, ...session().items.slice(1)] }));
    const second = renderToday();
    expect(await title()).toHaveTextContent("Welcome back, Camille");
    second.unmount();

    // A practice answer alone also counts as started.
    getToday.mockResolvedValue(reply({ practice: [writeSent] }));
    const third = renderToday();
    expect(await title()).toHaveTextContent("Welcome back, Camille");
    third.unmount();

    getToday.mockResolvedValue(reply());
    at(15);
    skyValue.phase = "day";
    skyValue.livePhase = "day";
    const fourth = renderToday();
    expect(await title()).toHaveTextContent("Good afternoon, Camille");
    fourth.unmount();

    at(21, 30);
    skyValue.phase = "night";
    skyValue.livePhase = "night";
    const fifth = renderToday();
    expect(await title()).toHaveTextContent("Good evening, Camille");
    fifth.unmount();

    // No first name: the greeting alone.
    authValue.user.first_name = "";
    at(9);
    skyValue.phase = "morning";
    skyValue.livePhase = "morning";
    const sixth = renderToday();
    expect(await title()).toHaveTextContent(/^Good morning$/);
    sixth.unmount();

    authValue.user.first_name = "Camille";
    await i18n.changeLanguage("fr");
    renderToday();
    expect(await title()).toHaveTextContent(/^Bonjour Camille$/);
  });

  it("the line follows the session, in English and in French", async () => {
    at(9);
    const oneAnswered = [{ ...session().items[0], answer: answered() }, ...session().items.slice(1)];
    const twoAnswered = [...allAnswered().slice(0, 2), session().items[2]];
    const skipped = { id: 33, status: "skipped", given: "", mark: null };
    const sent = { id: 34, status: "pending", given: "Ma journée était longue.", mark: null };
    const speakOpen = { id: "s1", kind: "speak", prompt: "Parle de ta journée.", answer: null };
    const speakSent = { ...speakOpen, answer: sent };
    // [session, English line, French line]
    const cases = [
      // Not started: no "N minutes today" line in the header (Daily Goal widget carries minutes).
      [reply(), null, null],
      [reply({ minutes: 1 }), null, null],
      // Questions left, then whatever practice is still open.
      [reply({ items: oneAnswered, practice: [writeOpen, speakOpen] }), "2 questions left, then writing and speaking.", "Encore 2 questions, puis l'écriture et l'oral."],
      [reply({ items: twoAnswered, practice: [writeOpen] }), "1 question left, then writing.", "Encore 1 question, puis l'écriture."],
      [reply({ items: twoAnswered, practice: [writeOpen, speakOpen] }), "1 question left, then writing and speaking.", "Encore 1 question, puis l'écriture et l'oral."],
      // Writing done before the questions: only speaking follows, or nothing.
      [reply({ practice: [writeSent, speakOpen] }), "3 questions left, then speaking.", "Encore 3 questions, puis l'oral."],
      [reply({ items: oneAnswered, practice: [writeSent] }), "2 questions left.", "Encore 2 questions."],
      [reply({ items: oneAnswered, practice: [{ ...writeOpen, answer: skipped }, speakOpen] }), "2 questions left, then speaking.", "Encore 2 questions, puis l'oral."],
      // An older session with no practice items.
      [reply({ items: oneAnswered }), "2 questions left.", "Encore 2 questions."],
      [reply({ items: twoAnswered }), "1 question left.", "Encore 1 question."],
      // Questions done, practice open.
      [reply({ items: allAnswered(), practice: [writeOpen, speakOpen] }), "Writing and speaking left.", "Il reste l'écriture et l'oral."],
      [reply({ items: allAnswered(), practice: [writeOpen, speakSent] }), "Writing left.", "Il reste l'écriture."],
      [reply({ items: allAnswered(), practice: [writeSent, speakOpen] }), "Speaking left.", "Il reste l'oral."],
      // Done: everything answered or skipped, or no practice at all.
      [reply({ items: allAnswered(), practice: [writeSent, speakSent] }), "You're done for today. Something extra?", "C'est fait pour aujourd'hui. Un petit extra ?"],
      [reply({ items: allAnswered(), practice: [{ ...writeOpen, answer: skipped }] }), "You're done for today. Something extra?", "C'est fait pour aujourd'hui. Un petit extra ?"],
      [reply({ items: allAnswered() }), "You're done for today. Something extra?", "C'est fait pour aujourd'hui. Un petit extra ?"],
    ];
    for (const [lang, column] of [["en", 1], ["fr", 2]]) {
      await i18n.changeLanguage(lang);
      for (const row of cases) {
        getToday.mockResolvedValue(row[0]);
        const view = renderToday();
        await title();
        const sibling = screen.getByRole("heading", { level: 1 }).nextElementSibling;
        if (row[column] === null) expect(sibling).toBeNull();
        else expect(sibling.textContent).toBe(row[column]);
        view.unmount();
      }
    }
  });

  it("the line and the plan follow a practice answer sent on this visit", async () => {
    const user = userEvent.setup();
    getToday.mockResolvedValue(reply({ items: allAnswered(), practice: [writeOpen] }));
    getPractice.mockReturnValue(new Promise(() => {}));
    sendPractice.mockResolvedValue({ data: writeSent });
    renderToday();
    expect(await screen.findByText("Writing left.")).toBeInTheDocument();
    const plan = screen.getByRole("region", { name: "Today's plan" });
    expect(within(plan).getByText("5 min")).toBeInTheDocument();
    const write = screen.getByRole("region", { name: "Write" });
    await user.type(within(write).getByRole("textbox"), "Mon quartier est calme et vert.");
    await user.click(within(write).getByRole("button", { name: "Send for marking" }));
    expect(await screen.findByText("You're done for today. Something extra?")).toBeInTheDocument();
    expect(within(plan).getByText("Done")).toBeInTheDocument();
  });

  it("shows the plan with time or progress", async () => {
    getToday.mockResolvedValue(
      reply({
        items: [{ ...session().items[0], answer: answered() }, ...session().items.slice(1)],
        practice: [writeOpen, { id: "s1", kind: "speak", prompt: "Parle de ta journée.", answer: null }],
      }),
    );
    renderToday();
    const plan = await screen.findByRole("region", { name: "Today's plan" });
    const list = within(plan).getByRole("list", { name: "Today's plan" });
    const rows = within(list).getAllByRole("listitem").map((li) => li.textContent);
    expect(rows).toEqual([
      "Read the article2 min",
      "Quick questions1 of 3",
      "Write a few lines5 min",
      "Speak for a minute1 min",
    ]);
    expect(plan).toHaveClass("glass");
  });

  it("puts every part of the session on a glass panel, never on the notebook sheet", async () => {
    getToday.mockResolvedValue(reply({ items: allAnswered(), practice: [writeOpen] }));
    renderToday();
    await title();
    for (const name of ["Read", "The weather", "Practice", "Examples", "Write"]) {
      expect(screen.getByRole("region", { name })).toHaveClass("glass");
    }
    expect(screen.getByText("How this was made").closest(".glass")).not.toBeNull();
    expect(screen.queryByTestId("sheet-margin")).not.toBeInTheDocument();
  });

  it("done shows the two extra links", async () => {
    const user = userEvent.setup();
    getToday.mockResolvedValue(reply({ items: allAnswered(), practice: [writeOpen] }));
    const view = renderToday();
    await title();
    expect(screen.queryByRole("link", { name: "Read another article" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Practise your weakest points" })).not.toBeInTheDocument();
    view.unmount();

    getToday.mockResolvedValue(reply({ items: allAnswered(), practice: [writeSent] }));
    startReview.mockResolvedValue({ data: { id: 5 } });
    renderToday();
    await title();
    // The score and the rating stay as they were.
    expect(screen.getByText("3 of 3 answered, 3 right")).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "This session was:" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Read another article" })).toHaveAttribute("href", "/news");
    await user.click(screen.getByRole("button", { name: "Practise your weakest points" }));
    expect(startReview).toHaveBeenCalledWith("weakest");
    expect(await screen.findByText("review page")).toBeInTheDocument();
  });

  it("English learner sees panels and no session call", async () => {
    at(9);
    authValue.user.target_language = "en";
    // English rows keep the English headword in `english`, its French meaning in `french`.
    getRandomVocabulary.mockResolvedValue({
      data: { english: "to borrow", french: "emprunter", example: "Can I borrow it?" },
    });
    renderToday();
    expect(await title()).toHaveTextContent("Good morning, Camille");
    expect(screen.getByText("Here is your day.")).toBeInTheDocument();
    const streak = await screen.findByRole("region", { name: "Streak" });
    expect(streak).toHaveTextContent("5 days");
    const cards = screen.getByRole("link", { name: /Flashcards due/ });
    expect(cards).toHaveAttribute("href", "/practice/srs");
    expect(cards).toHaveTextContent("6");
    const word = await screen.findByRole("region", { name: "Word of the day" });
    expect(within(word).getByText("to borrow")).toHaveAttribute("lang", "en");
    expect(within(word).getByText("emprunter")).toHaveAttribute("lang", "fr");
    expect(within(word).getByText("Can I borrow it?")).toHaveAttribute("lang", "en");
    expect(getToday).not.toHaveBeenCalled();
    expect(listFollowUps).not.toHaveBeenCalled();
    expect(screen.queryByText("dashboard page")).not.toBeInTheDocument();
  });

  it("English learners get the widget grid, no rail", async () => {
    authValue.user.target_language = "en";
    renderToday();
    expect(await screen.findByRole("region", { name: "Streak" })).toBeInTheDocument();
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Practising today" })).not.toBeInTheDocument();
  });

  it("a French learner gets the slim rail beside the session and the three default widgets in WidgetBoard", async () => {
    getToday.mockResolvedValue(
      reply({ targets: [{ key: "g.subj", label_fr: "le subjonctif présent", label_en: "", kind: "grammar" }] }),
    );
    renderToday();
    const rail = await screen.findByRole("complementary", { name: "Your day" });
    expect(await within(rail).findByRole("region", { name: "Today's plan" })).toBeInTheDocument();
    const focus = within(rail).getByRole("region", { name: "Practising today" });
    expect(within(focus).getByText("le subjonctif présent")).toHaveAttribute("lang", "fr");
    expect(within(focus).getByText("2 old mistakes came back.")).toBeInTheDocument();
    // Stats and Word of the day graduated out of the rail into the Bento board.
    expect(within(rail).queryByRole("region", { name: "Word of the day" })).not.toBeInTheDocument();
    const board = await screen.findByRole("region", { name: "Your day at a glance" });
    expect(within(board).getByRole("region", { name: "Daily goal" })).toBeInTheDocument();
    expect(within(board).getByRole("region", { name: "Word of the day" })).toBeInTheDocument();
    expect(within(board).getByRole("region", { name: "7-day rhythm" })).toBeInTheDocument();
    // The session, and how it was made, are not in the rail.
    expect(within(rail).queryByText("Le marché du matin")).not.toBeInTheDocument();
    expect(screen.getByText("Le marché du matin")).toBeInTheDocument();
    expect(within(rail).queryByRole("button", { name: "How this was made" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "How this was made" })).toBeInTheDocument();
  });

  it("widget board loads independently and never holds up the session", async () => {
    getHome.mockReturnValue(new Promise(() => {}));
    renderToday();
    expect(await screen.findByText("Le marché du matin")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Today's plan" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Your day at a glance" })).not.toBeInTheDocument();
  });

  it("for English learners, the word of the day stays the same all day and changes the next day", async () => {
    authValue.user.target_language = "en";
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 11, 14, 9, 0));
    getRandomVocabulary.mockResolvedValue({ data: { english: "to stroll", french: "flâner" } });
    const first = renderToday();
    expect(within(await screen.findByRole("region", { name: "Word of the day" })).getByText("to stroll")).toBeInTheDocument();
    first.unmount();
    expect(getRandomVocabulary).toHaveBeenCalledTimes(1);

    // Back later the same day: the same word, no call.
    getRandomVocabulary.mockResolvedValue({ data: { english: "a puddle", french: "une flaque" } });
    vi.setSystemTime(new Date(2026, 11, 14, 21, 0));
    const second = renderToday();
    expect(within(await screen.findByRole("region", { name: "Word of the day" })).getByText("to stroll")).toBeInTheDocument();
    second.unmount();
    expect(getRandomVocabulary).toHaveBeenCalledTimes(1);

    // The next day: a new word.
    vi.setSystemTime(new Date(2026, 11, 15, 9, 0));
    renderToday();
    expect(within(await screen.findByRole("region", { name: "Word of the day" })).getByText("a puddle")).toBeInTheDocument();
    expect(getRandomVocabulary).toHaveBeenCalledTimes(2);
    expect(getHome).not.toHaveBeenCalled();
  });

  it("widget board hides cleanly on /api/core/home/ failure", async () => {
    getHome.mockRejectedValue(new Error("down"));
    renderToday();
    await title();
    await waitFor(() => expect(getHome).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole("region", { name: "Your day at a glance" })).not.toBeInTheDocument();
    expect(screen.getByText("Le marché du matin")).toBeInTheDocument();
  });

  it("an English learner whose panels all fail still sees the greeting", async () => {
    authValue.user.target_language = "en";
    getStats.mockRejectedValue(new Error("down"));
    getSRSDueCards.mockRejectedValue(new Error("down"));
    getRandomVocabulary.mockRejectedValue(new Error("down"));
    renderToday();
    expect(await screen.findByText("Here is your day.")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole("region", { name: "Word of the day" })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain(String.fromCodePoint(0x2014));
  });

  it("surfaces a 1-line personalization summary in the header on the sky in English and French", async () => {
    getToday.mockResolvedValue(
      reply({
        article: { ...session().article, topic: "culture" },
        returning_mistakes: 2,
      }),
    );
    const first = renderToday();
    const heading = await screen.findByRole("heading", { level: 1 });
    const header = heading.closest("header");
    const summary = within(header).getByText("Tailored for you: 2 returning mistakes and a read on culture.");
    expect(summary).toHaveClass("text-fg");
    first.unmount();

    await i18n.changeLanguage("fr");
    renderToday();
    const frHeader = (await screen.findByRole("heading", { level: 1 })).closest("header");
    expect(
      within(frHeader).getByText("Préparé pour toi : 2 erreurs revenues et un article sur la culture."),
    ).toHaveClass("text-fg");
  });

  it("keeps DOM order matching mobile (session, rail, widget board) and places with grid only from lg", async () => {
    renderToday();
    const rail = await screen.findByRole("complementary", { name: "Your day" });
    const board = await screen.findByRole("region", { name: "Your day at a glance" });
    const mobileBar = screen.getByRole("region", { name: "Current step" });
    const articleTitle = screen.getByText("Le marché du matin");
    const follows = (a, b) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(mobileBar, articleTitle)).toBe(true);
    expect(follows(articleTitle, rail)).toBe(true);
    expect(follows(rail, board)).toBe(true);

    const grid = rail.parentElement;
    for (const child of grid.children) expect(child.className).not.toMatch(/(^|\s)(lg:)?order-/);
    expect(board).toHaveClass("lg:col-span-2", "lg:row-start-1");
    expect(rail).toHaveClass("lg:col-start-1", "lg:row-start-2");
    expect(grid.firstElementChild).toHaveClass("lg:col-start-2", "lg:row-start-2");
    expect(grid.firstElementChild).toContainElement(mobileBar);
  });

  it("updates the Daily Goal widget estimate live on answering a question without changing daily_pick reason", async () => {
    const user = userEvent.setup();
    answerToday.mockResolvedValue({
      data: { correct: true, expected: "le", explanation: "Masculine.", helped: false },
    });
    renderToday();
    const goalCard = await screen.findByRole("region", { name: "Daily goal" });
    expect(within(goalCard).getByText("about 0 min")).toBeInTheDocument();
    const pickCard = screen.getByRole("region", { name: "Word of the day" });
    expect(within(pickCard).getByText("Picked for your level")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "le" }));
    // First answer credits 2 min article reading + 1 min question = about 3 min.
    expect(await within(goalCard).findByText("about 3 min")).toBeInTheDocument();
    // Frozen daily_pick reason stays unchanged.
    expect(within(pickCard).getByText("Picked for your level")).toBeInTheDocument();
  });

  it("asks for home only once the session has loaded, so a first visit builds the session once", async () => {
    let resolveToday;
    getToday.mockReturnValue(
      new Promise((resolve) => {
        resolveToday = resolve;
      }),
    );
    renderToday();
    await new Promise((r) => setTimeout(r, 0));
    expect(getToday).toHaveBeenCalledTimes(1);
    expect(getHome).not.toHaveBeenCalled();
    await act(async () => resolveToday(reply()));
    await title();
    await waitFor(() => expect(getHome).toHaveBeenCalledTimes(1));
  });

  it("asks for home again after Retry, once the session loads", async () => {
    getToday.mockRejectedValueOnce(new Error("down"));
    renderToday();
    await screen.findByRole("button", { name: "Retry" });
    expect(getHome).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    await title();
    await waitFor(() => expect(getHome).toHaveBeenCalledTimes(1));
  });

  const reviewDue = { data: { due: 8, next_due_at: null, has_practised: true, open_review_id: null } };
  const homeWithReview = () =>
    homeReply({
      rhythm: {
        ...homeData().rhythm,
        core_review: { due: 8, next_due_at: null, has_practised: true, open_review_id: null },
      },
    });

  it("keeps the review line in the header while home loads, then hands it to the Daily Goal widget (never both)", async () => {
    getReviewSummary.mockResolvedValue(reviewDue);
    let resolveHome;
    getHome.mockReturnValue(
      new Promise((resolve) => {
        resolveHome = resolve;
      }),
    );
    renderToday();
    const header = (await title()).closest("header");
    expect(await within(header).findByText("8 practice points due for review")).toBeInTheDocument();
    expect(within(header).getByRole("button", { name: "Start" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Daily goal" })).not.toBeInTheDocument();

    await act(async () => resolveHome(homeWithReview()));
    const goalCard = await screen.findByRole("region", { name: "Daily goal" });
    expect(within(goalCard).getByRole("button", { name: /8\s*practice due/ })).toBeInTheDocument();
    expect(within(header).queryByText(/practice points due/)).not.toBeInTheDocument();
    expect(within(header).queryByRole("button", { name: "Start" })).not.toBeInTheDocument();
  });

  it("falls back to the header review line when home fails, so a review can still start", async () => {
    getReviewSummary.mockResolvedValue(reviewDue);
    startReview.mockResolvedValue({ data: { id: 31 } });
    getHome.mockRejectedValue(new Error("down"));
    renderToday();
    const header = (await title()).closest("header");
    expect(await within(header).findByText("8 practice points due for review")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Your day at a glance" })).not.toBeInTheDocument();
    await userEvent.click(within(header).getByRole("button", { name: "Start" }));
    expect(startReview).toHaveBeenCalledWith("due");
    expect(await screen.findByText("review page")).toBeInTheDocument();
  });

  it("falls back to the header review line when home has no daily goal", async () => {
    getReviewSummary.mockResolvedValue(reviewDue);
    getHome.mockResolvedValue(homeReply({ daily_goal: null }));
    renderToday();
    const header = (await title()).closest("header");
    await screen.findByRole("region", { name: "7-day rhythm" });
    // The line loads its own summary, which may land after the board.
    expect(await within(header).findByText("8 practice points due for review")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Daily goal" })).not.toBeInTheDocument();
  });

  it("credits the reading once when two answers resolve before a re-render, matching a reload", async () => {
    const user = userEvent.setup();
    const resolvers = [];
    answerToday.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvers.push(resolve);
        }),
    );
    renderToday();
    const goalCard = await screen.findByRole("region", { name: "Daily goal" });
    expect(within(goalCard).getByText("about 0 min")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "le" }));
    await user.click(screen.getByRole("button", { name: "False" }));
    expect(resolvers).toHaveLength(2);
    await act(async () => {
      resolvers[0]({ data: { correct: true, expected: "le", explanation: "Masculine.", helped: false } });
      resolvers[1]({ data: { correct: true, expected: false, explanation: "It opens early.", helped: false } });
    });
    // A reload counts 2 min reading (once) + 2 answered questions = about 4 min.
    expect(await within(goalCard).findByText("about 4 min")).toBeInTheDocument();
    expect(within(goalCard).queryByText("about 6 min")).not.toBeInTheDocument();
  });

  it("renders the mobile current-step bar above the session", async () => {
    renderToday();
    await screen.findByRole("complementary", { name: "Your day" });
    const mobileBar = screen.getByRole("region", { name: "Current step" });
    expect(mobileBar).toHaveClass("lg:hidden");
    expect(within(mobileBar).getByText("Read the article")).toBeInTheDocument();
    expect(within(mobileBar).getByRole("link", { name: "Jump" })).toHaveAttribute("href", "#today-read");
  });
});

