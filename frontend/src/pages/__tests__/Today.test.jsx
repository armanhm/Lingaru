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
import { getSRSDueCards, saveWordToFlashcards } from "../../api/progress";
import { getRandomVocabulary } from "../../api/content";
import { homeData, homeReply, reply, session } from "../../test/todayData";
import { dropDrafts, keepDraft, readDraft } from "../../lib/sessionDrafts";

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
  getSRSDueCards.mockReset();
  getSRSDueCards.mockResolvedValue({ data: { cards: [], count: 6 } });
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
    expect(within(header).queryByText(/minutes today/i)).not.toBeInTheDocument();
    expect(within(header).queryByText(/practice points due/i)).not.toBeInTheDocument();
    const goalCard = await screen.findByRole("region", { name: "Daily goal" });
    expect(within(goalCard).getByRole("button", { name: /8\s*practice due/ })).toBeInTheDocument();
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
    const cards = screen.getByRole("link", { name: /Flashcards due/ });
    expect(cards).toHaveAttribute("href", "/practice/srs");
    expect(cards).toHaveTextContent("6");
    const word = await screen.findByRole("region", { name: "Word of the day" });
    expect(within(word).getByText("to borrow")).toHaveAttribute("lang", "en");
    expect(within(word).getByText("emprunter")).toHaveAttribute("lang", "fr");
    expect(within(word).getByText("Can I borrow it?")).toHaveAttribute("lang", "en");
    expect(getToday).not.toHaveBeenCalled();
    expect(listFollowUps).not.toHaveBeenCalled();
  });

  it("English learners get the widget grid, no rail and no session card", async () => {
    authValue.user.target_language = "en";
    renderToday();
    expect(await screen.findByRole("region", { name: "Streak" })).toBeInTheDocument();
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Today's session" })).not.toBeInTheDocument();
  });

  it("widget board loads independently and never holds up the session card", async () => {
    getHome.mockReturnValue(new Promise(() => {}));
    renderToday();
    expect(await screen.findByRole("region", { name: "Today's session" })).toBeInTheDocument();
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
    expect(screen.getByRole("region", { name: "Today's session" })).toBeInTheDocument();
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

  it("shows the three default widgets, and nothing of the session itself", async () => {
    renderToday();
    const board = await screen.findByRole("region", { name: "Your day at a glance" });
    expect(within(board).getByRole("region", { name: "Daily goal" })).toBeInTheDocument();
    expect(within(board).getByRole("region", { name: "Word of the day" })).toBeInTheDocument();
    expect(within(board).getByRole("region", { name: "7-day rhythm" })).toBeInTheDocument();
    const card = await sessionCard();
    expect(card.compareDocumentPosition(board) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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
    await userEvent.click(within(card).getByRole("link", { name: "Start" }));
    await screen.findByText("Le marché du matin");
    expect(where()).toBe("/today/session");
    expect(getToday).toHaveBeenLastCalledWith({ open: true });
  });

  it("the session card says what the session is built around, with one button: Start, Continue or a look back", async () => {
    getToday.mockResolvedValue(reply({ article: { ...session().article, topic: "culture" } }));
    const first = renderToday();
    const card = await sessionCard();
    expect(card).toHaveTextContent("Tailored for you: 2 returning mistakes and a read on culture.");
    expect(within(card).getAllByRole("link")).toHaveLength(1);
    expect(within(card).getByRole("link", { name: "Start" })).toHaveAttribute("href", "/today/session");
    expect((await title()).nextElementSibling).toBeNull();
    first.unmount();

    getToday.mockResolvedValue(reply({ items: oneAnswered(), practice: [writeOpen] }));
    const second = renderToday();
    expect(within(await sessionCard()).getByRole("link", { name: "Continue" })).toHaveAttribute("href", "/today/session");
    expect((await title()).nextElementSibling).toHaveTextContent("2 questions left, then writing.");
    second.unmount();

    getToday.mockResolvedValue(reply({ items: allAnswered(), practice: [writeSent] }));
    const third = renderToday();
    expect(within(await sessionCard()).getByRole("link", { name: "See it again" })).toHaveAttribute("href", "/today/session");
    third.unmount();

    await i18n.changeLanguage("fr");
    getToday.mockResolvedValue(reply());
    renderToday();
    const fr = await screen.findByRole("region", { name: "Ta séance du jour" });
    expect(within(fr).getByRole("link", { name: "Commencer" })).toBeInTheDocument();
  });

  it("error shows Retry and retry focuses the title", async () => {
    getToday.mockRejectedValueOnce(new Error("boom"));
    renderToday();
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not load today's session.");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    const heading = await screen.findByRole("heading", { level: 1, name: /Camille/ });
    await waitFor(() => expect(heading).toHaveFocus());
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

  const ring = () => screen.findByRole("region", { name: "Daily goal" });
  const start = async () => {
    renderToday();
    expect(await within(await ring()).findByText("about 0 min")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("link", { name: "Start" }));
    await screen.findByText("Le marché du matin");
  };

  it("shows the new minutes, the reading counted once, without changing the word's reason", async () => {
    await start();
    await userEvent.click(screen.getByRole("button", { name: "le" }));
    await userEvent.click(screen.getByRole("button", { name: "False" }));
    await waitFor(() => expect(screen.getByText("2/3")).toBeInTheDocument());
    await userEvent.click(screen.getByRole("link", { name: "See your page" }));
    // 2 min for the reading, once, and 1 for each question.
    expect(await within(await ring()).findByText("about 4 min")).toBeInTheDocument();
    expect(screen.queryByText("about 0 min")).not.toBeInTheDocument();
    expect(screen.getByText("1 question left, then writing.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Continue" })).toBeInTheDocument();
    const pick = screen.getByRole("region", { name: "Word of the day" });
    expect(within(pick).getByText("Picked for your level")).toBeInTheDocument();
  });

  it("the browser's Back button leads to the same fresh page", async () => {
    await start();
    await userEvent.click(screen.getByRole("button", { name: "le" }));
    await waitFor(() => expect(screen.getByText("1/3")).toBeInTheDocument());
    await userEvent.click(screen.getByRole("button", { name: "browser back" }));
    expect(where()).toBe("/today");
    expect(await within(await ring()).findByText("about 3 min")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Continue" })).toBeInTheDocument();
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
    expect(await within(await ring()).findByText("about 0 min")).toBeInTheDocument();
    await act(async () => release[1]());
    expect(within(await ring()).getByText("about 0 min")).toBeInTheDocument();
    await act(async () => release[0]());
    expect(await within(await ring()).findByText("about 4 min")).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: "Continue" })).toBeInTheDocument();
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
    expect(await within(await ring()).findByText("about 0 min")).toBeInTheDocument();
    const calls = getToday.mock.calls.length;
    getToday.mockRejectedValueOnce(new Error("down"));
    await act(async () => sent());
    expect(getToday).toHaveBeenCalledTimes(calls + 1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(await sessionCard()).toBeInTheDocument();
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
    await userEvent.click(await screen.findByRole("link", { name: "Start" }));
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
    await act(async () => fireEvent(document, new Event("visibilitychange")));
    expect(getToday).toHaveBeenCalledTimes(1);
    vi.setSystemTime(Date.UTC(2026, 11, 2, 13, 0)); // 03:00 there
    await act(async () => fireEvent(document, new Event("visibilitychange")));
    expect(getToday).toHaveBeenCalledTimes(2);
  });
});
