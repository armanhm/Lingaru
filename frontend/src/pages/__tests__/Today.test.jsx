import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import userEvent from "@testing-library/user-event";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import i18n from "../../i18n";

const authValue = { user: { username: "camille", first_name: "Camille", target_language: "fr" } };
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authValue }));
const skyValue = { phase: "morning", livePhase: "morning", weather: "clear", dark: false };
vi.mock("../../contexts/SkyContext", () => ({ useSky: () => skyValue }));
vi.mock("../../api/gamification", () => ({ getStats: vi.fn() }));
vi.mock("../../api/progress", () => ({ getFlashcardPlan: vi.fn(), saveWordToFlashcards: vi.fn() }));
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
import TodaySession from "../TodaySession";
import {
  getToday,
  getHome,
  answerToday,
  sendFeedback,
  getReviewSummary,
  listFollowUps,
  sendPractice,
  getPractice,
  startReview,
} from "../../api/core";
import { getStats } from "../../api/gamification";
import { getFlashcardPlan, saveWordToFlashcards } from "../../api/progress";
import { getRandomVocabulary } from "../../api/content";
import { homeData, homeReply, reply, session } from "../../test/todayData";
import { dropDrafts, keepDraft, readDraft } from "../../lib/sessionDrafts";
import { effectsRun } from "../../test/effectsRun";

// Where the router is, and the browser's own Back button.
function Where() {
  const { pathname, hash } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <p data-testid="where">{pathname + hash}</p>
      <button type="button" onClick={() => navigate(-1)}>browser back</button>
    </>
  );
}
const where = () => screen.getByTestId("where").textContent;

function renderToday(path = "/today") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Where />
      <Routes>
        <Route path="/today" element={<Today />} />
        <Route path="/today/session" element={<TodaySession />} />
        <Route path="/today/review" element={<p>review page</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

const planReply = (reviews, fresh = 0, done = 0) => ({
  data: { cards: [], count: 0, plan: { reviews, new: fresh, done, finished: reviews + fresh === 0 } },
});

beforeEach(async () => {
  getToday.mockReset();
  getHome.mockReset();
  answerToday.mockReset();
  sendFeedback.mockReset();
  localStorage.clear();
  dropDrafts();
  delete authValue.user.timezone;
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
  getFlashcardPlan.mockReset();
  getFlashcardPlan.mockResolvedValue(planReply(4, 2));
  getRandomVocabulary.mockReset();
  getRandomVocabulary.mockResolvedValue({
    data: { french: "flâner", english: "to stroll", pronunciation: "flɑ.ne", example: "J'aime flâner le soir." },
  });
  saveWordToFlashcards.mockReset();
  sendPractice.mockReset();
  getPractice.mockReset();
  startReview.mockReset();
  await i18n.changeLanguage("en");
});

afterEach(() => {
  vi.useRealTimers();
});

const answered = (given = "le") => ({ given, correct: true, expected: given, explanation: "" });
const oneAnswered = () => [{ ...session().items[0], answer: answered() }, ...session().items.slice(1)];
const allAnswered = () => session().items.map((it) => ({ ...it, answer: answered() }));
const writeOpen = { id: "w1", kind: "write", prompt: "Écris trois phrases sur ton quartier.", answer: null };
const writeSent = { ...writeOpen, answer: { id: 31, status: "pending", given: "Mon quartier est calme.", mark: null } };
const title = () => screen.findByRole("heading", { level: 1 });
const sessionCard = () => screen.findByRole("region", { name: "Today's session" });
// Only Date is faked, so user events and promises run as usual.
const at = (hour, minute = 0, day = 1) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 11, day, hour, minute));
};

describe("Today", () => {
  // Ruling 16: the header sits straight on the sky, so its text uses only the
  // on-sky roles the contrast gate checks (fg, link-sky), never fg-2, fg-3 or
  // the accents.
  it("writes the header on the sky in the on-sky text roles only", async () => {
    renderToday();
    const heading = await screen.findByRole("heading", { level: 1 });
    const header = heading.closest("header");
    expect(within(header).getByText("mardi 1 décembre 2026")).toHaveClass("text-fg");
    const offSky = /(^|\s)(text-fg-2|text-fg-3|text-accent|text-accent-strong)(\s|$)/;
    const wrong = [header, ...header.querySelectorAll("*")].filter((el) => offSky.test(el.getAttribute("class") || ""));
    expect(wrong.map((el) => el.outerHTML.slice(0, 80))).toEqual([]);
    expect(within(header).getByRole("button", { name: "Customize" })).toHaveClass("text-link-sky");
  });

  it("no longer redirects learners of English", async () => {
    authValue.user.target_language = "en";
    renderToday();
    expect(await screen.findByText("Here is your day.")).toBeInTheDocument();
    expect(getToday).not.toHaveBeenCalled();
  });

  it("learners of English never see these controls", async () => {
    authValue.user.target_language = "en";
    renderToday();
    expect(await screen.findByText("Here is your day.")).toBeInTheDocument();
    expect(screen.queryByText("What do you like to read?")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Not useful" })).not.toBeInTheDocument();
    expect(sendFeedback).not.toHaveBeenCalled();
  });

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
    const cards = screen.getByRole("link", { name: /Flashcards today/ });
    expect(cards).toHaveAttribute("href", "/practice/srs");
    expect(cards).toHaveTextContent(/6.*4 to review, 2 new/);
    const word = await screen.findByRole("region", { name: "Word of the day" });
    expect(within(word).getByText("to borrow")).toHaveAttribute("lang", "en");
    expect(within(word).getByText("emprunter")).toHaveAttribute("lang", "fr");
    expect(within(word).getByText("Can I borrow it?")).toHaveAttribute("lang", "en");
    expect(getToday).not.toHaveBeenCalled();
    expect(listFollowUps).not.toHaveBeenCalled();
  });

  it("an English learner's cards panel: done for today, or nothing at all without cards", async () => {
    authValue.user.target_language = "en";
    getFlashcardPlan.mockResolvedValue(planReply(0, 0, 17));
    const first = renderToday();
    expect(await screen.findByRole("link", { name: /Flashcards today/ })).toHaveTextContent(/Done for today$/);
    first.unmount();
    getFlashcardPlan.mockResolvedValue(planReply(0));
    renderToday();
    await screen.findByRole("region", { name: "Streak" });
    expect(screen.queryByText("Flashcards today")).not.toBeInTheDocument();
  });

  it("English learners get the widget grid, no rail and no session card", async () => {
    authValue.user.target_language = "en";
    renderToday();
    expect(await screen.findByRole("region", { name: "Streak" })).toBeInTheDocument();
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Today's session" })).not.toBeInTheDocument();
  });

  it("a slow home never holds up the session card, and nothing is said of the learner before it is known", async () => {
    getHome.mockReturnValue(new Promise(() => {}));
    renderToday();
    expect(await screen.findByRole("link", { name: /^Start/ })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Your path" })).not.toBeInTheDocument();
    expect(screen.queryByText(/first session|to discover|Not available/)).not.toBeInTheDocument();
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

  it("when home fails, one message says so with Retry, whatever cards are kept, and the session is there", async () => {
    getHome.mockRejectedValue(new Error("down"));
    renderToday();
    // It is tried once more by itself when the session arrives.
    await screen.findByRole("link", { name: /^Start/ });
    await waitFor(() => expect(getHome).toHaveBeenCalledTimes(2));
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not load your progress.");
    for (const name of ["Your path", "Your compass", "Your days"]) {
      expect(screen.queryByRole("region", { name })).not.toBeInTheDocument();
    }
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveFocus());
    getHome.mockResolvedValue(homeReply());
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("region", { name: "Your path" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });

  it("a path that failed alone is said at the top, with Retry", async () => {
    getHome.mockResolvedValue(homeReply({ path: null, failed: ["path"] }));
    renderToday();
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not load your path.");
    expect(screen.getByRole("region", { name: "Your compass" })).toBeInTheDocument();
    getHome.mockResolvedValue(homeReply());
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("region", { name: "Your path" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });

  it.each([["compass", "Your compass"], ["days", "Your days"]])("Retry in the %s card keeps the focus in the card", async (part, name) => {
    getHome.mockResolvedValue(homeReply({ [part]: null, failed: [part] }));
    renderToday();
    const card = await screen.findByRole("region", { name });
    await userEvent.click(within(card).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.getByText("Not available right now.")).toHaveFocus());
    getHome.mockResolvedValue(homeReply());
    await userEvent.click(within(card).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.getByRole("heading", { name })).toHaveFocus());
    expect(screen.queryByText("Not available right now.")).not.toBeInTheDocument();
  });

  it("a part that failed on its own is never shown as a first day", async () => {
    getHome.mockResolvedValue(homeReply({ path: null, compass: null, days: null, failed: ["path", "compass", "days"] }));
    renderToday();
    expect(await screen.findAllByText("Not available right now.")).toHaveLength(2);
    expect(screen.queryByRole("region", { name: "Your path" })).not.toBeInTheDocument();
    expect(screen.queryByText(/first session|first square|to discover/)).not.toBeInTheDocument();
    expect(await screen.findByRole("region", { name: "Flashcards" })).toBeInTheDocument();
  });

  it("a day without flashcards or practice points has no card about them", async () => {
    const none = { reviews: 0, new: 0, done: 0, finished: true };
    getHome.mockResolvedValue(homeReply({ rhythm: { ...homeReply().data.rhythm, flashcards: none } }));
    renderToday();
    expect(await screen.findByRole("region", { name: "Your path" })).toBeInTheDocument();
    expect(document.querySelector('[data-slot="flashcards"]')).toBeNull();
  });

  it("an English learner whose panels all fail still sees the greeting", async () => {
    authValue.user.target_language = "en";
    getStats.mockRejectedValue(new Error("down"));
    getFlashcardPlan.mockRejectedValue(new Error("down"));
    getRandomVocabulary.mockRejectedValue(new Error("down"));
    renderToday();
    expect(await screen.findByText("Here is your day.")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 0));
    expect(screen.queryByRole("region", { name: "Word of the day" })).not.toBeInTheDocument();
    expect(document.body.textContent).not.toContain(String.fromCodePoint(0x2014));
  });

  it("the board shows while the session is still on its way, and asks again for the word chosen with it", async () => {
    let resolveToday;
    getToday.mockReturnValue(
      new Promise((resolve) => {
        resolveToday = resolve;
      }),
    );
    getHome.mockResolvedValueOnce(homeReply({ daily_pick: null }));
    renderToday();
    expect(await screen.findByRole("region", { name: "Your path" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Your compass" })).toBeInTheDocument();
    expect(await sessionCard()).toHaveTextContent("Loading");
    expect(getHome).toHaveBeenCalledTimes(1);
    await act(async () => resolveToday(reply()));
    expect(await screen.findByRole("link", { name: /^Start/ })).toBeInTheDocument();
    expect(await screen.findByRole("region", { name: "Word of the day" })).toBeInTheDocument();
    expect(getHome).toHaveBeenCalledTimes(2);
  });

  it("does not ask for home twice when it already had the word", async () => {
    renderToday();
    await screen.findByRole("link", { name: /^Start/ });
    await screen.findByRole("region", { name: "Word of the day" });
    await new Promise((r) => setTimeout(r, 0));
    expect(getHome).toHaveBeenCalledTimes(1);
  });

  it("draws the path once a day", async () => {
    const first = renderToday();
    await screen.findByRole("region", { name: "Your path" });
    expect(localStorage.getItem("lingaru-played:dashboard")).toBe("2026-12-01");
    first.unmount();
    renderToday();
    await screen.findByRole("region", { name: "Your path" });
    expect(localStorage.getItem("lingaru-played:dashboard")).toBe("2026-12-01");
  });

  it("shows the path, the session, the compass, the days and the small cards, and nothing of the session itself", async () => {
    renderToday();
    const board = await screen.findByRole("region", { name: "Your progress" });
    await within(board).findByRole("region", { name: "Word of the day" });
    await within(board).findByRole("link", { name: /^Start/ });
    const cards = [...board.querySelectorAll("[data-slot]")].map((el) => el.dataset.slot);
    expect(cards).toEqual(["path", "session", "compass", "days", "word_of_day", "tcf", "flashcards"]);
    expect(screen.queryByText("Le marché du matin")).not.toBeInTheDocument();
    expect(screen.queryByText("Quel est le bon article ?")).not.toBeInTheDocument();
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(listFollowUps).not.toHaveBeenCalled();
  });

  it("reads the session without opening it: only the session page counts as opening it", async () => {
    renderToday();
    const card = await sessionCard();
    expect(getToday).toHaveBeenCalledTimes(1);
    expect(getToday).toHaveBeenCalledWith({ open: false });
    await userEvent.click(await within(card).findByRole("link", { name: /^Start/ }));
    await screen.findByText("Le marché du matin");
    expect(where()).toBe("/today/session");
    expect(getToday).toHaveBeenLastCalledWith({ open: true });
  });

  it("the session card has one way in: Start, Continue or, when all is done, what to do next", async () => {
    const first = renderToday();
    const card = await sessionCard();
    expect(await within(card).findByRole("link", { name: /^Start/ })).toHaveAttribute("href", "/today/session");
    first.unmount();

    getToday.mockResolvedValue(reply({ items: oneAnswered(), practice: [writeOpen] }));
    const second = renderToday();
    expect(await screen.findByRole("link", { name: /^Continue/ })).toHaveAttribute("href", "/today/session");
    second.unmount();

    getToday.mockResolvedValue(reply({ items: allAnswered(), practice: [writeSent] }));
    const third = renderToday();
    expect(await screen.findByRole("link", { name: "Go through 6 flashcards" })).toHaveAttribute("href", "/practice/srs");
    expect((await title()).nextElementSibling).toHaveTextContent("You're done for today. Something extra?");
    third.unmount();

    await i18n.changeLanguage("fr");
    getToday.mockResolvedValue(reply());
    renderToday();
    const fr = await screen.findByRole("region", { name: "Ta séance du jour" });
    expect(await within(fr).findByRole("link", { name: /^Commencer/ })).toBeInTheDocument();
  });

  it("a session that fails says so in its card with Retry, beside the board; Retry focuses its title", async () => {
    getToday.mockRejectedValueOnce(new Error("boom"));
    renderToday();
    const card = await sessionCard();
    expect(await within(card).findByRole("alert")).toHaveTextContent("We could not load today's session.");
    expect(await screen.findByRole("region", { name: "Your path" })).toBeInTheDocument();
    await userEvent.click(within(card).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.getByRole("heading", { name: "Today's session" })).toHaveFocus());
    expect(await screen.findByRole("link", { name: /^Start/ })).toBeInTheDocument();
    expect(getToday).toHaveBeenCalledTimes(2);
  });

  it("returns focus to the message when Retry fails again", async () => {
    getToday.mockRejectedValue(new Error("boom"));
    renderToday();
    await userEvent.click(await screen.findByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveFocus());
  });

  it("is a status while loading", () => {
    getToday.mockReturnValue(new Promise(() => {}));
    renderToday();
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("an old address of a part of the session leads to that part on its own page", async () => {
    getToday.mockResolvedValue(reply({ practice: [writeOpen] }));
    renderToday("/today#today-write-w1");
    expect(await screen.findByRole("region", { name: "Write" })).toHaveFocus();
    expect(where()).toBe("/today/session#today-write-w1");
    expect(getToday).not.toHaveBeenCalledWith({ open: false });
  });

  it("an English learner stays on the first page, whatever part the address names", async () => {
    authValue.user.target_language = "en";
    renderToday("/today/session#today-practice");
    expect(await screen.findByText("Here is your day.")).toBeInTheDocument();
    expect(where()).toBe("/today");
    expect(getToday).not.toHaveBeenCalled();
  });
});

// The server of these tests: it keeps the answers sent to it and counts the
// day's minutes as GET /core/home/ does (the reading once, 1 for a question,
// 5 for a text).
describe("Today after the session", () => {
  const right = { q1: "le", q2: false, q3: "le soleil" };
  let given;
  let texts;
  const minutes = () => {
    const started = Object.keys(given).length > 0 || texts > 0;
    return (started ? 2 : 0) + Object.keys(given).length + 5 * texts;
  };
  const save = (id, value) => {
    given[id] = { given: value, correct: value === right[id], expected: right[id], explanation: "Because." };
    return { data: { ...given[id], helped: false } };
  };
  const goal = () => homeReply({ daily_goal: { ...homeData().daily_goal, estimated_minutes: minutes() } });

  beforeEach(() => {
    given = {};
    texts = 0;
    getToday.mockImplementation(async () =>
      reply({
        items: session().items.map((it) => (given[it.id] ? { ...it, answer: given[it.id] } : it)),
        practice: [texts ? writeSent : writeOpen],
      }),
    );
    getHome.mockImplementation(async () => goal());
    answerToday.mockImplementation(async (_session, id, value) => save(id, value));
    getPractice.mockReturnValue(new Promise(() => {}));
  });

  const ring = sessionCard;
  const start = async () => {
    renderToday();
    expect(await within(await ring()).findByText("About 0 of 15 minutes today")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: /^Start/ }));
    await screen.findByText("Le marché du matin");
  };

  it("shows the new minutes, the reading counted once, without changing the word's reason", async () => {
    await start();
    await userEvent.click(screen.getByRole("button", { name: "le" }));
    await userEvent.click(screen.getByRole("button", { name: "False" }));
    await waitFor(() => expect(screen.getByText("2/3")).toBeInTheDocument());
    await userEvent.click(screen.getByRole("link", { name: "See your page" }));
    // 2 min for the reading, once, and 1 for each question.
    expect(await within(await ring()).findByText("About 4 of 15 minutes today")).toBeInTheDocument();
    expect(screen.queryByText("About 0 of 15 minutes today")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Continue/ })).toBeInTheDocument();
    const pick = screen.getByRole("region", { name: "Word of the day" });
    expect(within(pick).getByText("Picked for your level")).toBeInTheDocument();
  });

  it("the browser's Back button leads to the same fresh page", async () => {
    await start();
    await userEvent.click(screen.getByRole("button", { name: "le" }));
    await waitFor(() => expect(screen.getByText("1/3")).toBeInTheDocument());
    await userEvent.click(screen.getByRole("button", { name: "browser back" }));
    expect(where()).toBe("/today");
    expect(await within(await ring()).findByText("About 3 of 15 minutes today")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Continue/ })).toBeInTheDocument();
  });

  it("reads again once the answers still on their way are saved, so the ring is not left behind", async () => {
    const release = [];
    answerToday.mockImplementation(
      (_session, id, value) => new Promise((resolve) => release.push(() => resolve(save(id, value)))),
    );
    await start();
    await userEvent.click(screen.getByRole("button", { name: "le" }));
    await userEvent.click(screen.getByRole("button", { name: "False" }));
    await userEvent.click(screen.getByRole("link", { name: "Back to Today" }));
    // Both are still on their way: the page shows at once what the server knows.
    expect(await within(await ring()).findByText("About 0 of 15 minutes today")).toBeInTheDocument();
    await act(async () => release[1]());
    expect(within(await ring()).getByText("About 0 of 15 minutes today")).toBeInTheDocument();
    await act(async () => release[0]());
    expect(await within(await ring()).findByText("About 4 of 15 minutes today")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: /^Continue/ })).toBeInTheDocument();
  });

  it("reads again after a text still on its way, and keeps what it shows when that reading fails", async () => {
    let sent;
    sendPractice.mockImplementation(
      () =>
        new Promise((resolve) => {
          sent = () => {
            texts = 1;
            resolve({ data: writeSent });
          };
        }),
    );
    await start();
    const write = screen.getByRole("region", { name: "Write" });
    await userEvent.type(within(write).getByRole("textbox"), "Mon quartier est calme et vert.");
    await userEvent.click(within(write).getByRole("button", { name: "Send for marking" }));
    await userEvent.click(screen.getByRole("link", { name: "Back to Today" }));
    expect(await within(await ring()).findByText("About 0 of 15 minutes today")).toBeInTheDocument();
    const calls = getToday.mock.calls.length;
    getToday.mockRejectedValueOnce(new Error("down"));
    await act(async () => sent());
    expect(getToday).toHaveBeenCalledTimes(calls + 1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(await sessionCard()).toBeInTheDocument();
  });

  it("a path that fails again after Retry is said again, and a later quiet success leaves the focus alone", async () => {
    at(23, 30);
    getHome.mockImplementation(async () => homeReply({ path: null, failed: ["path"] }));
    renderToday();
    await sessionCard();
    const retry = () => userEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByRole("alert");
    await retry();
    await waitFor(() => expect(screen.getByRole("alert")).toHaveFocus());
    // The request itself fails: the page keeps what it shows and says so again.
    getHome.mockRejectedValueOnce(new Error("down"));
    await retry();
    await waitFor(() => expect(screen.getByRole("alert")).toHaveFocus());

    const customize = screen.getByRole("button", { name: "Customize" });
    customize.focus();
    getHome.mockImplementation(async () => homeReply());
    at(8, 0, 2);
    await effectsRun();
    fireEvent(document, new Event("visibilitychange"));
    expect(await screen.findByRole("region", { name: "Your path" })).toBeInTheDocument();
    expect(customize).toHaveFocus();
  });

  it("reads again when the page is left open past 03:00, and not before", async () => {
    at(23, 30);
    renderToday();
    await sessionCard();
    await ring();
    saveWordToFlashcards.mockResolvedValue({});
    await userEvent.click(screen.getByRole("button", { name: "Save to flashcards" }));
    expect(await screen.findByText("Saved to flashcards")).toBeInTheDocument();
    at(2, 59, 2);
    await effectsRun();
    fireEvent(document, new Event("visibilitychange"));
    expect(getToday).toHaveBeenCalledTimes(1);
    getToday.mockImplementation(async () => reply({ id: 8, date: "2026-12-02" }));
    const pick = { ...homeData().daily_pick, headword: "bouquiner", point_key: "word:bouquiner" };
    getHome.mockImplementation(async () => homeReply({ daily_pick: pick }));
    at(8, 0, 2);
    fireEvent(document, new Event("visibilitychange"));
    expect(await screen.findByText("mercredi 2 décembre 2026")).toBeInTheDocument();
    expect(getToday).toHaveBeenCalledTimes(2);
    // The new word is not marked as saved because yesterday's was.
    expect(await screen.findByText("bouquiner")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save to flashcards" })).toBeInTheDocument();
    expect(getHome).toHaveBeenCalledTimes(2);
    // Once for the new day.
    await effectsRun();
    fireEvent(document, new Event("visibilitychange"));
    expect(getToday).toHaveBeenCalledTimes(2);
  });

  // An answer still being saved while the learner leaves and comes back.
  const held = () => {
    const release = [];
    answerToday.mockImplementation(
      (_session, id, value) =>
        new Promise((resolve) => release.push(() => resolve(given[id] ? { data: { ...given[id], helped: false } } : save(id, value)))),
    );
    return release;
  };
  const leaveAndReturn = async () => {
    await userEvent.click(screen.getByRole("link", { name: "Back to Today" }));
    await userEvent.click(await screen.findByRole("link", { name: /^Start/ }));
    await screen.findByText("Le marché du matin");
  };

  it("back in the session, an answer sent before leaving arrives with its correction", async () => {
    const release = held();
    await start();
    await userEvent.click(screen.getByRole("button", { name: "la" }));
    await leaveAndReturn();
    expect(screen.getByText("0/3")).toBeInTheDocument();
    const box = screen.getByRole("textbox", { name: "Écrivez : the sun" });
    await userEvent.type(box, "le so");
    await act(async () => release[0]());
    expect(await screen.findByText("1/3")).toBeInTheDocument();
    expect(screen.getByText("la").tagName).toBe("S");
    expect(screen.queryByRole("button", { name: "la" })).not.toBeInTheDocument();
    // The learner goes on where they are.
    expect(box).toHaveFocus();
    expect(box).toHaveValue("le so");
  });

  it("another tap on a question whose first answer was on its way shows the answer that counts", async () => {
    const release = held();
    await start();
    await userEvent.click(screen.getByRole("button", { name: "la" }));
    await leaveAndReturn();
    await userEvent.click(screen.getByRole("button", { name: "le" }));
    await act(async () => {
      release[0]();
      release[1]();
    });
    expect(await screen.findByText("1/3")).toBeInTheDocument();
    expect(screen.getByText("la").tagName).toBe("S");
    expect(screen.getByText("le").tagName).not.toBe("S");
  });

  it("back in the session, a text sent before leaving is there once it is saved", async () => {
    let sent;
    sendPractice.mockImplementation(
      () =>
        new Promise((resolve) => {
          sent = () => {
            texts = 1;
            resolve({ data: writeSent });
          };
        }),
    );
    await start();
    const write = () => screen.getByRole("region", { name: "Write" });
    await userEvent.type(within(write()).getByRole("textbox"), "Mon quartier est calme.");
    await userEvent.click(within(write()).getByRole("button", { name: "Send for marking" }));
    await leaveAndReturn();
    // Until the server has it, the text is still the learner's to send.
    expect(within(write()).getByRole("textbox")).toHaveValue("Mon quartier est calme.");
    await act(async () => sent());
    await waitFor(() => expect(within(write()).queryByRole("textbox")).not.toBeInTheDocument());
    expect(within(write()).getByText("Mon quartier est calme.")).toBeInTheDocument();
    expect(readDraft(7, "w1")).toBe("");
  });

  it("keeps a half-written text and a half-typed answer while the learner looks at the first page", async () => {
    await start();
    await userEvent.type(within(screen.getByRole("region", { name: "Write" })).getByRole("textbox"), "Mon quartier");
    await userEvent.type(screen.getByRole("textbox", { name: "Écrivez : the sun" }), "le sol");
    await leaveAndReturn();
    expect(within(screen.getByRole("region", { name: "Write" })).getByRole("textbox")).toHaveValue("Mon quartier");
    expect(screen.getByRole("textbox", { name: "Écrivez : the sun" })).toHaveValue("le sol");
    // In memory only.
    expect(JSON.stringify({ ...localStorage, ...sessionStorage })).not.toMatch(/quartier|le sol/);
    expect(where()).toBe("/today/session");
    // Gone once sent.
    await userEvent.type(screen.getByRole("textbox", { name: "Écrivez : the sun" }), "eil");
    await userEvent.click(screen.getByRole("button", { name: "Check" }));
    await waitFor(() => expect(screen.getByText("1/3")).toBeInTheDocument());
    expect(readDraft(7, "q3")).toBe("");
  });

  it("puts yesterday's drafts away once the new day's session is read", async () => {
    keepDraft(6, "w1", "hier");
    keepDraft(7, "w1", "Mon quartier");
    renderToday();
    await sessionCard();
    expect(readDraft(6, "w1")).toBe("");
    expect(readDraft(7, "w1")).toBe("Mon quartier");
  });

  it("a reading that fails at the turn of the day is tried again at the next check", async () => {
    at(23, 30);
    renderToday();
    await sessionCard();
    at(8, 0, 2);
    getToday.mockRejectedValueOnce(new Error("down"));
    await effectsRun();
    await act(async () => fireEvent(document, new Event("visibilitychange")));
    expect(getToday).toHaveBeenCalledTimes(2);
    expect(screen.getByText("mardi 1 décembre 2026")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    getToday.mockImplementation(async () => reply({ id: 8, date: "2026-12-02" }));
    await act(async () => fireEvent(document, new Event("visibilitychange")));
    expect(await screen.findByText("mercredi 2 décembre 2026")).toBeInTheDocument();
    expect(getToday).toHaveBeenCalledTimes(3);
  });

  it("the day turns at 03:00 on the learner's clock, not on a device far ahead of it", async () => {
    // The learner lives in Honolulu, behind any zone these tests run in.
    authValue.user.timezone = "Pacific/Honolulu";
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2026, 11, 2, 6, 0)); // 20:00 on the 1st there
    renderToday();
    await sessionCard();
    vi.setSystemTime(Date.UTC(2026, 11, 2, 12, 59)); // 02:59 there
    await effectsRun();
    await act(async () => fireEvent(document, new Event("visibilitychange")));
    expect(getToday).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.UTC(2026, 11, 2, 13, 0)); // 03:00 there
    await act(async () => fireEvent(document, new Event("visibilitychange")));
    expect(getToday).toHaveBeenCalledTimes(2);
  });
});
