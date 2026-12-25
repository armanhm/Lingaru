import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { shellRoute } from "../../test/routeTable";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";

const authValue = {
  user: { id: 1, username: "camille", mode: "general", target_language: "fr", preferences: {} },
  logout: vi.fn(),
};
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authValue }));
vi.mock("../../components/OnboardingModal", () => ({ default: () => null }));
vi.mock("../../api/progress", () => ({
  getFlashcards: vi.fn(),
  submitSRSReview: vi.fn(),
  undoSRSReview: vi.fn(),
}));
vi.mock("../../api/media", () => ({ generateTTS: vi.fn() }));

import { getFlashcards, submitSRSReview, undoSRSReview } from "../../api/progress";
import Layout from "../../components/Layout";
import Surface from "../../components/shell/Surface";
import SRSReview from "../SRSReview";
import { effectsRun } from "../../test/effectsRun";

const CARDS = [
  { id: 11, french: "la bibliothèque", english: "library", pronunciation: "bi.bli.jɔ.tɛk", example_sentence: "J'emprunte trois livres." },
  { id: 12, french: "le marché", english: "market", pronunciation: "", example_sentence: "" },
  { id: 13, french: "la gare", english: "station", pronunciation: "", example_sentence: "" },
];

const PLAN = { reviews: 0, new: 0, done: 0, waiting: 0, finished: false, next_day: null, more: false };

// The day as the server gives it: the cards, then (asked again at the end)
// the finished plan.
function due(cards = CARDS, plan = {}, after = {}) {
  const day = { cards, count: cards.length, plan: { ...PLAN, reviews: cards.length, finished: !cards.length, ...plan } };
  const end = { cards: [], count: 0, plan: { ...PLAN, done: cards.length, finished: true, next_day: tomorrow(), ...after } };
  getFlashcards.mockReset();
  getFlashcards.mockResolvedValueOnce({ data: day }).mockResolvedValue({ data: end });
}

function dayFromNow(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
}
const tomorrow = () => dayFromNow(1);

// Where the card sits, read from its inline transform as numbers. The string
// itself is not stable across jsdom versions: jsdom 29 keeps
// "translate(0px, 0px)", jsdom 31 serialises the shortest form "translate(0px)"
// (a missing y means 0). A part that is not there at all reads as null.
function cardPose(el) {
  const t = el.style.transform;
  const move = t.match(/translate\(\s*(-?[\d.]+)px\s*(?:,\s*(-?[\d.]+)px\s*)?\)/);
  const turn = t.match(/rotate\(\s*(-?[\d.]+)deg\s*\)/);
  const size = t.match(/scale\(\s*(-?[\d.]+)\s*(?:,\s*(-?[\d.]+)\s*)?\)/);
  // "+ 0" turns a -0 into 0 so toEqual compares the plain numbers.
  return {
    x: move ? Number(move[1]) + 0 : null,
    y: move ? Number(move[2] ?? 0) + 0 : null,
    rotate: turn ? Number(turn[1]) + 0 : null,
    // scale(s) and scale(s, s) are the same; an uneven pair reads as null.
    scale: size && (size[2] === undefined || size[2] === size[1]) ? Number(size[1]) : null,
  };
}

// The page as App.jsx routes it: on the sky, in focus, inside the shell.
function open() {
  return render(
    <MemoryRouter initialEntries={["/practice/srs"]}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="practice/srs" element={<Surface sky focus><SRSReview /></Surface>} />
          <Route path="practice" element={<p>Practice hub</p>} />
          <Route path="practice/quiz/random" element={<p>Random quiz</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

// The card with this word, once the page listens to its keys.
const word = async (text) => {
  const front = await screen.findByText(text, { selector: "[data-card-front]" });
  await effectsRun();
  return front;
};
const rated = () => submitSRSReview.mock.calls.map(([answer]) => [answer.cardId, answer.rating]);
const srs = en.practice.srs;
const done = () => screen.findByRole("heading", { name: srs.doneTitle });
const undoButton = () => screen.queryByRole("button", { name: srs.undo });
const noNetwork = () => Promise.reject(new Error("Network Error"));
// Without a connection every send fails; back, the calls are counted afresh.
const goOnline = (online) => {
  for (const send of [submitSRSReview, undoSRSReview]) {
    send.mockReset().mockImplementation(online ? () => Promise.resolve({ data: {} }) : noNetwork);
  }
  if (online) act(() => { window.dispatchEvent(new Event("online")); });
};
const http = (status) => Object.assign(new Error("refused"), { response: { status } });

beforeEach(async () => {
  await i18n.changeLanguage("en");
  vi.restoreAllMocks();
  submitSRSReview.mockReset().mockResolvedValue({ data: {} });
  undoSRSReview.mockReset().mockResolvedValue({ data: {} });
  // Each test is another learner, with nothing waiting on the device.
  localStorage.clear();
  authValue.user = { ...authValue.user, id: authValue.user.id + 1 };
  // jsdom has no pointer capture.
  Element.prototype.setPointerCapture = vi.fn();
});

describe("Flashcards", () => {
  it("Space/Enter reveal, ArrowLeft/Down/Right rate again/hard/good, keys 1/2/3 the same", async () => {
    const user = userEvent.setup();
    due([...CARDS, { id: 14, french: "le pont", english: "bridge" }, { id: 15, french: "la rue", english: "street" }, { id: 16, french: "le parc", english: "park" }]);
    open();

    // Space reveals, then the arrows rate.
    await word("la bibliothèque");
    expect(screen.queryByText("library")).toBeNull();
    await user.keyboard(" ");
    expect(screen.getByText("library")).toBeInTheDocument();
    await user.keyboard("{ArrowLeft}");
    await word("le marché");
    await user.keyboard("{Enter}");
    await user.keyboard("{ArrowDown}");
    await word("la gare");
    await user.keyboard(" {ArrowRight}");
    // Keys 1, 2, 3 are Again, Hard, I knew it.
    await word("le pont");
    await user.keyboard(" 1");
    await word("la rue");
    await user.keyboard(" 2");
    await word("le parc");
    await user.keyboard(" 3");
    // The two marked Again come back.
    await word("la bibliothèque");
    await user.keyboard(" 3");
    await word("le pont");
    await user.keyboard(" 2");
    await done();
    expect(rated()).toEqual([
      [11, "again"], [12, "hard"], [13, "good"], [14, "again"], [15, "hard"], [16, "good"], [11, "good"], [14, "hard"],
    ]);
    const refs = submitSRSReview.mock.calls.map(([answer]) => answer.ref);
    expect(new Set(refs).size).toBe(8);
    // Sent at once, so none says when it was given.
    expect(submitSRSReview.mock.calls.every(([answer]) => answer.answeredAt === undefined)).toBe(true);
  });

  it("Space and Enter on a focused button press that button, not the card", async () => {
    const user = userEvent.setup();
    due();
    open();
    await word("la bibliothèque");
    await user.keyboard(" ");
    // Space on Again answers Again, once.
    screen.getByRole("button", { name: new RegExp(srs.again) }).focus();
    await user.keyboard(" ");
    await word("le marché");
    expect(rated()).toEqual([[11, "again"]]);
    // Enter on Undo takes it back; the card in front is not turned.
    undoButton().focus();
    await user.keyboard("{Enter}");
    await word("la bibliothèque");
    expect(undoSRSReview).toHaveBeenCalledTimes(1);
  });

  // The next card comes from a timer (after the fly-off), outside any event.
  // A key pressed the moment it is in the DOM, before React's passive
  // effects run, must still reach the new card's bindings.
  it("a key pressed the moment the next card shows is not lost", async () => {
    const user = userEvent.setup();
    due();
    open();
    await word("la bibliothèque");
    await user.keyboard(" 3");
    let pressed = false;
    const observer = new MutationObserver(() => {
      const front = document.querySelector("[data-card-front]");
      if (pressed || front?.textContent !== "le marché") return;
      pressed = true;
      fireEvent.keyDown(window, { key: " " });
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    try {
      await word("le marché");
      expect(pressed).toBe(true);
      expect(await screen.findByRole("group", { name: en.practice.srs.rate })).toBeInTheDocument();
      expect(screen.getByText("market")).toBeInTheDocument();
    } finally {
      observer.disconnect();
    }
  });

  it("keys do nothing to rate before the answer shows", async () => {
    const user = userEvent.setup();
    due();
    open();
    await word("la bibliothèque");
    await user.keyboard("{ArrowRight}3");
    expect(submitSRSReview).not.toHaveBeenCalled();
    expect(screen.queryByRole("group", { name: en.practice.srs.rate })).toBeNull();
  });

  it("the reveal and the ratings are buttons too", async () => {
    const user = userEvent.setup();
    due();
    open();
    await word("la bibliothèque");
    await user.click(screen.getByRole("button", { name: en.practice.srs.reveal }));
    const ratings = screen.getByRole("group", { name: en.practice.srs.rate });
    await user.click(within(ratings).getByRole("button", { name: en.practice.srs.hard }));
    await word("le marché");
    expect(rated()).toEqual([[11, "hard"]]);
  });

  it("a fast double press of a rating submits once", async () => {
    const user = userEvent.setup();
    due();
    open();

    // Two clicks on I knew it.
    await word("la bibliothèque");
    await user.keyboard(" ");
    const easy = within(screen.getByRole("group", { name: en.practice.srs.rate })).getByRole("button", { name: en.practice.srs.good });
    await user.dblClick(easy);
    await word("le marché");
    expect(rated()).toEqual([[11, "good"]]);

    // Two presses of the same key, then two different keys, in one tick.
    await user.keyboard(" ");
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    await word("la gare");
    expect(rated()).toEqual([[11, "good"], [12, "good"]]);
    await user.keyboard(" ");
    fireEvent.keyDown(window, { key: "3" });
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    await done();
    expect(rated()).toEqual([[11, "good"], [12, "good"], [13, "good"]]);
  });

  it("focus moves to the card on reveal and after each rating, not on load", async () => {
    const user = userEvent.setup();
    due();
    open();
    await word("la bibliothèque");
    expect(document.body).toHaveFocus();
    await user.click(screen.getByRole("button", { name: en.practice.srs.reveal }));
    expect(screen.getByRole("region", { name: "la bibliothèque" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: en.practice.srs.hard }));
    await word("le marché");
    await waitFor(() => expect(screen.getByRole("region", { name: "le marché" })).toHaveFocus());
    await user.keyboard(" ");
    expect(screen.getByRole("region", { name: "le marché" })).toHaveFocus();
    await user.keyboard("3");
    await word("la gare");
    await waitFor(() => expect(screen.getByRole("region", { name: "la gare" })).toHaveFocus());
    await user.keyboard(" 2");
    // The end is a card too.
    const end = await screen.findByRole("region", { name: srs.doneTitle });
    await waitFor(() => expect(end).toHaveFocus());
  });

  it("learners of English see the meaning, unless the card has none of its own", async () => {
    const user = userEvent.setup();
    authValue.user = { ...authValue.user, target_language: "en" };
    try {
      due([
        { id: 21, french: "emprunter", english: "to borrow", pronunciation: "", example_sentence: "" },
        // A word of Our Notes: the same word on both sides.
        { id: 22, french: "gist", english: "gist", pronunciation: "", example_sentence: "" },
      ]);
      open();
      await word("to borrow");
      expect(screen.queryByText("emprunter")).toBeNull();
      await user.keyboard(" ");
      expect(screen.getByText("emprunter")).toHaveAttribute("lang", "fr");
      await user.keyboard("3");
      await word("gist");
      await user.keyboard(" ");
      expect(screen.getAllByText("gist")).toHaveLength(1);
      expect(screen.getByText(srs.rateHint)).toBeInTheDocument();
    } finally {
      authValue.user = { ...authValue.user, target_language: "fr" };
    }
  });

  it("swipe directions still rate", async () => {
    due();
    open();
    const swipe = async (front, dx, dy) => {
      await word(front);
      fireEvent.keyDown(window, { key: " " });
      const card = screen.getByRole("region", { name: front });
      fireEvent.pointerDown(card, { clientX: 200, clientY: 200, pointerId: 1 });
      fireEvent.pointerMove(card, { clientX: 200 + dx, clientY: 200 + dy, pointerId: 1 });
      fireEvent.pointerUp(card, { clientX: 200 + dx, clientY: 200 + dy, pointerId: 1 });
    };
    await swipe("la bibliothèque", 120, 0); // right: I knew it
    await swipe("le marché", -120, 0); // left: Again
    await swipe("la gare", 0, 120); // down: Hard
    await word("le marché");
    expect(rated()).toEqual([[11, "good"], [12, "again"], [13, "hard"]]);
  });

  it("a short drag snaps back and rates nothing", async () => {
    due();
    open();
    await word("la bibliothèque");
    fireEvent.keyDown(window, { key: " " });
    const card = screen.getByRole("region", { name: "la bibliothèque" });
    fireEvent.pointerDown(card, { clientX: 200, clientY: 200, pointerId: 1 });
    fireEvent.pointerMove(card, { clientX: 240, clientY: 210, pointerId: 1 });
    // Mid drag the card follows the pointer, which also proves cardPose reads offsets.
    expect(cardPose(card)).toMatchObject({ x: 40, y: 10, scale: 1.02 });
    expect(cardPose(card).rotate).toBeGreaterThan(0);
    fireEvent.pointerUp(card, { clientX: 240, clientY: 210, pointerId: 1 });
    expect(submitSRSReview).not.toHaveBeenCalled();
    // Back at rest: no x or y offset, no tilt, normal size.
    expect(cardPose(card)).toEqual({ x: 0, y: 0, rotate: 0, scale: 1 });
  });

  it("says what is left of the day, reviews then new words", async () => {
    const user = userEvent.setup();
    due(CARDS, { reviews: 1, new: 2 });
    open();
    await word("la bibliothèque");
    expect(screen.getByText("1 to review, 2 new")).toBeInTheDocument();
    await user.keyboard(" 3");
    await word("le marché");
    expect(screen.getByText("2 new words")).toBeInTheDocument();
    await user.keyboard(" 3");
    await word("la gare");
    expect(screen.getByText("1 new word")).toBeInTheDocument();
  });

  it("asks for the whole day, whatever an old cards-per-session setting says", async () => {
    authValue.user = { ...authValue.user, preferences: { flashcard_count: 5 } };
    due();
    open();
    await word("la bibliothèque");
    expect(getFlashcards).toHaveBeenCalledWith({});
  });

  it("a card marked Again comes back at the end, not counted twice", async () => {
    const user = userEvent.setup();
    due();
    open();
    await word("la bibliothèque");
    await user.keyboard(" 1");
    await word("le marché");
    expect(screen.getByText("0 of 3")).toBeInTheDocument();
    await user.keyboard(" 2");
    await word("la gare");
    await user.keyboard(" 3");
    await word("la bibliothèque");
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
    expect(screen.getByText(srs.repeat)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "la bibliothèque" })).toHaveAccessibleDescription(srs.repeat);
    await user.keyboard(" 3");
    await done();
    // Hard is known; the first answer says what was not.
    expect(screen.getByText("You went through 3 cards: 2 known, 1 to see again.")).toBeInTheDocument();
  });

  describe("undo", () => {
    const refOf = (n) => submitSRSReview.mock.calls[n][0].ref;

    it("by button, after a key: the card is back, its answer shown, and the server told", async () => {
      const user = userEvent.setup();
      due();
      open();
      await word("la bibliothèque");
      expect(undoButton()).toBeNull();
      await user.keyboard(" 1");
      await word("le marché");
      await user.click(undoButton());
      await word("la bibliothèque");
      expect(screen.getByText("library")).toBeInTheDocument();
      expect(screen.getByRole("group", { name: srs.rate })).toBeInTheDocument();
      expect(undoButton()).toBeNull();
      await waitFor(() => expect(undoSRSReview).toHaveBeenCalledWith({ cardId: 11, ref: refOf(0) }));
      await waitFor(() => expect(screen.getByRole("region", { name: "la bibliothèque" })).toHaveFocus());
      expect(screen.getByText(srs.undone)).toHaveAttribute("role", "status");

      // Rated anew: it does not come back at the end any more.
      await user.keyboard("3");
      await word("le marché");
      await user.keyboard(" 3");
      await word("la gare");
      await user.keyboard(" 3");
      await done();
      expect(rated()).toEqual([[11, "again"], [11, "good"], [12, "good"], [13, "good"]]);
      expect(screen.getByText("You went through 3 cards and knew them all.")).toBeInTheDocument();
    });

    it("by the key u, after a swipe and after a click, even while the card flies off", async () => {
      const user = userEvent.setup();
      due();
      open();
      await word("la bibliothèque");
      await user.keyboard(" ");
      const card = screen.getByRole("region", { name: "la bibliothèque" });
      fireEvent.pointerDown(card, { clientX: 200, clientY: 200, pointerId: 1 });
      fireEvent.pointerMove(card, { clientX: 80, clientY: 200, pointerId: 1 });
      fireEvent.pointerUp(card, { clientX: 80, clientY: 200, pointerId: 1 });
      await user.keyboard("u");
      // It never left.
      expect(cardPose(screen.getByRole("region", { name: "la bibliothèque" }))).toMatchObject({ x: 0, y: 0 });
      await new Promise((resolve) => { setTimeout(resolve, 400); });
      expect(screen.getByRole("region", { name: "la bibliothèque" })).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: srs.good }));
      await word("le marché");
      await user.keyboard("u");
      await word("la bibliothèque");
      expect(screen.getByText("0 of 3")).toBeInTheDocument();
      await waitFor(() => expect(undoSRSReview.mock.calls.map(([u]) => u.ref)).toEqual([refOf(0), refOf(1)]));
      // Nothing more to take back.
      await user.keyboard("u");
      expect(undoSRSReview).toHaveBeenCalledTimes(2);
    });

    it("while the card flies off, with the button: the focus stays on the card", async () => {
      const user = userEvent.setup();
      due();
      open();
      await word("la bibliothèque");
      await user.keyboard(" 1");
      await user.click(undoButton());
      expect(undoButton()).toBeNull();
      expect(screen.getByRole("region", { name: "la bibliothèque" })).toHaveFocus();
    });

    it("on the last card, from Done for today", async () => {
      const user = userEvent.setup();
      due([CARDS[0]]);
      open();
      await word("la bibliothèque");
      await user.keyboard(" 3");
      await done();
      await user.click(undoButton());
      await word("la bibliothèque");
      expect(screen.queryByRole("heading", { name: srs.doneTitle })).toBeNull();
      await user.keyboard("2");
      await done();
      expect(rated()).toEqual([[11, "good"], [11, "hard"]]);
    });

    it("after a few more were asked for: the card comes before them", async () => {
      const user = userEvent.setup();
      due([CARDS[0]], {}, { waiting: 1, more: true });
      open();
      await word("la bibliothèque");
      await user.keyboard(" 3");
      await done();
      // Found first: the button comes with the end's own request, which would
      // else take the reply queued here.
      const more = await screen.findByRole("button", { name: srs.more });
      getFlashcards.mockResolvedValueOnce({ data: { cards: [CARDS[1]], count: 1, plan: { ...PLAN, reviews: 1, done: 1 } } });
      await user.click(more);
      await word("le marché");
      await user.click(undoButton());
      await word("la bibliothèque");
      expect(screen.getByText("0 of 2")).toBeInTheDocument();
      await user.keyboard("3");
      await word("le marché");
    });
  });

  describe("the end of the day", () => {
    const finish = async (user) => {
      await word("la bibliothèque");
      await user.keyboard(" 3");
      await done();
    };

    it("says what was done and when the next cards come", async () => {
      const user = userEvent.setup();
      due([CARDS[0]], {}, { done: 6 });
      open();
      await finish(user);
      expect(screen.getByText("You went through 1 card and knew it.")).toBeInTheDocument();
      expect(await screen.findByText("That makes 6 cards today.")).toBeInTheDocument();
      expect(screen.getByText("The next cards come tomorrow.")).toBeInTheDocument();
      // Nothing waits: no word about others, and nothing more to offer.
      expect(screen.queryByText(srs.spread)).toBeNull();
      expect(screen.queryByRole("button", { name: srs.more })).toBeNull();
      expect(screen.getByRole("link", { name: en.common.backToPractice })).toHaveAttribute("href", "/practice");
    });

    it("with reviews waiting: spread over the next days, without a number, and a few more", async () => {
      const user = userEvent.setup();
      due([CARDS[0]], {}, { waiting: 140, more: true });
      open();
      await finish(user);
      expect(await screen.findByText(srs.spread)).toBeInTheDocument();
      expect(document.body.textContent).not.toContain("140");

      getFlashcards.mockResolvedValueOnce({ data: { cards: [CARDS[1]], count: 1, plan: { ...PLAN, reviews: 1, done: 1 } } });
      await user.click(screen.getByRole("button", { name: srs.more }));
      await word("le marché");
      expect(getFlashcards).toHaveBeenLastCalledWith({ more: 10 });
      expect(screen.getByText("0 of 1")).toBeInTheDocument();
      await waitFor(() => expect(screen.getByRole("region", { name: "le marché" })).toHaveFocus());
    });

    it("a finished day opened again says so", async () => {
      due([], { done: 17, next_day: tomorrow(), more: true });
      open();
      await done();
      expect(screen.getByText("You went through 17 cards today.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: srs.more })).toBeInTheDocument();
      expect(undoButton()).toBeNull();
    });

    it("cards that joined the day meanwhile are offered, and the day is not called done", async () => {
      const user = userEvent.setup();
      due([CARDS[0]], {}, { finished: false, reviews: 1, next_day: null });
      open();
      await word("la bibliothèque");
      await user.keyboard(" 3");
      expect(await screen.findByText(srs.leftToday)).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: srs.doneTitle })).toBeNull();
      expect(screen.getByRole("heading", { name: srs.roundTitle })).toBeInTheDocument();
      due([CARDS[2]]);
      await user.click(screen.getByRole("button", { name: srs.goOn }));
      await word("la gare");
    });

    it("nothing to do is not done: it says when the next cards come", async () => {
      due([], { next_day: dayFromNow(9) });
      open();
      expect(await screen.findByRole("heading", { name: srs.emptyTitle })).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: srs.doneTitle })).toBeNull();
      const day = new Intl.DateTimeFormat("en", { day: "numeric", month: "long" }).format(new Date(`${dayFromNow(9)}T12:00:00`));
      expect(screen.getByText(`The next cards come on ${day}.`)).toBeInTheDocument();
      expect(screen.getByRole("link", { name: en.common.backToPractice })).toHaveAttribute("href", "/practice");
      expect(screen.getByRole("link", { name: srs.takeQuiz })).toHaveAttribute("href", "/practice/quiz/random");
      // Leave stays, so the learner is never stuck without the menu.
      expect(screen.getByRole("link", { name: en.exercise.leave })).toHaveAttribute("href", "/practice");
    });

    it("a learner without any card is told where cards come from", async () => {
      due([]);
      open();
      expect(await screen.findByText(srs.noCards)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: srs.learnMore })).toBeNull();
    });

    it("a learner who wants no new words may still learn a few", async () => {
      due([], { more: true });
      open();
      expect(await screen.findByRole("button", { name: srs.learnMore })).toBeInTheDocument();
      expect(screen.queryByText(srs.noCards)).toBeNull();
    });
  });

  describe("without a connection", () => {
    it("an answer is kept, said to wait, and sent once when it is back, with its time", async () => {
      const user = userEvent.setup();
      due();
      open();
      await word("la bibliothèque");
      goOnline(false);
      const before = Date.now();
      await user.keyboard(" 1");
      await word("le marché");
      await user.keyboard(" 3");
      await word("la gare");
      const line = await screen.findByText(/^2 answers are not sent yet/);
      expect(line.closest('[role="status"]')).not.toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();

      vi.spyOn(Date, "now").mockReturnValue(before + 60_000);
      goOnline(true);
      await waitFor(() => expect(rated()).toEqual([[11, "again"], [12, "good"]]));
      for (const [answer] of submitSRSReview.mock.calls) {
        expect(Date.parse(answer.answeredAt)).toBeGreaterThanOrEqual(before);
        expect(Date.parse(answer.answeredAt)).toBeLessThan(before + 60_000);
      }
      await waitFor(() => expect(screen.queryByText(/not sent yet/)).toBeNull());
    });

    it("undo of an answer that waits its turn sends nothing at all", async () => {
      const user = userEvent.setup();
      due();
      open();
      await word("la bibliothèque");
      goOnline(false);
      await user.keyboard(" 1");
      await word("le marché");
      await user.keyboard(" 1");
      await word("la gare");
      await user.keyboard("u");
      await word("le marché");
      goOnline(true);
      await user.keyboard("3");
      await word("la gare");
      await waitFor(() => expect(rated()).toEqual([[11, "again"], [12, "good"]]));
      expect(undoSRSReview).not.toHaveBeenCalled();
    });

    it("undo after a send without a reply goes to the server; 404 there is the end of it", async () => {
      const user = userEvent.setup();
      due();
      submitSRSReview.mockImplementationOnce(noNetwork);
      undoSRSReview.mockRejectedValueOnce(Object.assign(new Error("none"), { response: { status: 404 } }));
      open();
      await word("la bibliothèque");
      await user.keyboard(" 1");
      await word("le marché");
      await screen.findByText(/^1 answer is not sent yet/);
      await user.keyboard("u");
      await word("la bibliothèque");
      await waitFor(() => expect(undoSRSReview).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(screen.queryByText(/not sent yet/)).toBeNull());
      expect(submitSRSReview).toHaveBeenCalledTimes(1);
      expect(screen.queryByText(/could not be saved/)).toBeNull();
    });

    it("Done for today works offline, and says more once the answers are sent", async () => {
      const user = userEvent.setup();
      due([CARDS[0]]);
      open();
      await word("la bibliothèque");
      goOnline(false);
      await user.keyboard(" 3");
      await done();
      await screen.findByText(/^1 answer is not sent yet/);
      expect(screen.queryByText("The next cards come tomorrow.")).toBeNull();
      goOnline(true);
      expect(await screen.findByText("The next cards come tomorrow.")).toBeInTheDocument();
    });

    it("a card whose answer the server does not have yet is not asked again", async () => {
      const user = userEvent.setup();
      due();
      submitSRSReview.mockRejectedValue(Object.assign(new Error("down"), { response: { status: 500 } }));
      const first = open();
      await word("la bibliothèque");
      await user.keyboard(" 3");
      await word("le marché");
      await screen.findByText(/^1 answer is not sent yet/);
      first.unmount();
      due();
      open();
      await word("le marché");
      expect(screen.getByText("0 of 2")).toBeInTheDocument();
    });

    it("an answer the server refuses for good is said to be lost", async () => {
      const user = userEvent.setup();
      due();
      submitSRSReview.mockRejectedValueOnce(Object.assign(new Error("gone"), { response: { status: 404 } }));
      open();
      await word("la bibliothèque");
      await user.keyboard(" 3");
      await word("le marché");
      expect(await screen.findByText("1 answer could not be saved.")).toBeInTheDocument();
      // Taken back, there is nothing left to say about it.
      await user.keyboard("u");
      await word("la bibliothèque");
      expect(screen.queryByText(/could not be saved/)).toBeNull();
      expect(undoSRSReview).not.toHaveBeenCalled();
    });

    it("a refusal is not said again with the next cards", async () => {
      const user = userEvent.setup();
      due([CARDS[0]], {}, { waiting: 3, more: true });
      submitSRSReview.mockRejectedValueOnce(http(404));
      const first = open();
      await word("la bibliothèque");
      await user.keyboard(" 3");
      await screen.findByText("1 answer could not be saved.");
      const more = await screen.findByRole("button", { name: srs.more });
      getFlashcards.mockResolvedValueOnce({ data: { cards: [CARDS[1]], count: 1, plan: { ...PLAN, reviews: 1 } } });
      submitSRSReview.mockRejectedValueOnce(http(404));
      await user.click(more);
      await word("le marché");
      expect(screen.queryByText(/could not be saved/)).toBeNull();
      // Nor on the next visit.
      await user.keyboard(" 3");
      await screen.findByText("1 answer could not be saved.");
      first.unmount();
      due([CARDS[2]]);
      open();
      await word("la gare");
      expect(screen.queryByText(/could not be saved/)).toBeNull();
    });

    it("an undo the server refuses is said, as the answer still counts", async () => {
      const user = userEvent.setup();
      due();
      open();
      await word("la bibliothèque");
      await user.keyboard(" 1");
      await word("le marché");
      undoSRSReview.mockRejectedValueOnce(http(409));
      await user.keyboard("u");
      await word("la bibliothèque");
      const line = await screen.findByText("The answer to 1 card could not be taken back. It still counts.");
      expect(line.closest('[role="status"]')).not.toBeNull();
    });

    it("opened with nothing but answers that wait, it reads the day once they are sent", async () => {
      const left = [{ ref: "r1", cardId: 11, rating: "good", at: new Date().toISOString() }];
      localStorage.setItem(`lingaru:flashcard-answers:${authValue.user.id}`, JSON.stringify(left));
      goOnline(false);
      due([CARDS[0]], {}, { done: 1 });
      open();
      await screen.findByText(/^1 answer is not sent yet/);
      expect(getFlashcards).toHaveBeenCalledTimes(1);
      goOnline(true);
      expect(await screen.findByText("You went through 1 card today.")).toBeInTheDocument();
      expect(screen.getByText("The next cards come tomorrow.")).toBeInTheDocument();
      expect(getFlashcards).toHaveBeenCalledTimes(2);
    });
  });

  it("with less motion the card does not fly off", async () => {
    const user = userEvent.setup();
    const matchMedia = window.matchMedia;
    window.matchMedia = (query) => ({ matches: query.includes("reduce"), addEventListener() {}, removeEventListener() {} });
    try {
      due();
      open();
      await word("la bibliothèque");
      await user.keyboard(" ");
      const card = screen.getByRole("region", { name: "la bibliothèque" });
      fireEvent.keyDown(window, { key: "3" });
      expect(cardPose(card)).toEqual({ x: 0, y: 0, rotate: 0, scale: 1 });
      await word("le marché");
    } finally {
      window.matchMedia = matchMedia;
    }
  });

  it("a swipe the browser takes over (a scroll) rates nothing", async () => {
    due();
    open();
    await word("la bibliothèque");
    fireEvent.keyDown(window, { key: " " });
    const card = screen.getByRole("region", { name: "la bibliothèque" });
    fireEvent.pointerDown(card, { clientX: 200, clientY: 200, pointerId: 1 });
    fireEvent.pointerMove(card, { clientX: 200, clientY: 320, pointerId: 1 });
    fireEvent.pointerCancel(card, { pointerId: 1 });
    expect(cardPose(card)).toEqual({ x: 0, y: 0, rotate: 0, scale: 1 });
    expect(submitSRSReview).not.toHaveBeenCalled();
  });

  it("shows progress in the bar and leaves with Escape", async () => {
    const user = userEvent.setup();
    due();
    open();
    await word("la bibliothèque");
    expect(screen.getByText("0 of 3")).toBeInTheDocument();
    await user.keyboard(" 3");
    await word("le marché");
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(await screen.findByText("Practice hub")).toBeInTheDocument();
  });

  it("speaks French with tu", async () => {
    await i18n.changeLanguage("fr");
    due();
    open();
    await word("la bibliothèque");
    expect(screen.getByRole("link", { name: "Quitter" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: fr.practice.srs.reveal })).toBeInTheDocument();
    expect(Object.keys(fr.practice.srs).sort()).toEqual(Object.keys(en.practice.srs).sort());
    const dash = String.fromCodePoint(0x2014);
    for (const strings of [en.practice.srs, fr.practice.srs, en.exercise, fr.exercise]) {
      expect(JSON.stringify(strings)).not.toContain(dash);
      expect(JSON.stringify(strings)).not.toContain(String.fromCodePoint(0x2013));
    }
    expect(JSON.stringify(fr.practice.srs)).not.toMatch(/\bvous\b|\bvotre\b|\bvos\b/i);
  });

  it("sits on the sky with focus chrome", async () => {
    // App.jsx: the route declares <Surface sky focus>.
    expect(shellRoute("practice/srs")).toEqual({
      element: "<Surface sky focus><SRSReview /></Surface>",
      inGroup: false,
    });

    due();
    open();
    await word("la bibliothèque");
    expect(document.querySelector("header")).toBeNull();
    expect(screen.queryByRole("navigation", { name: en.layout.mainNav })).toBeNull();
    expect(screen.getByRole("main").querySelector(".page-sheet")).toBeNull();
    expect(document.documentElement.dataset.chrome).toBe("focus");
    expect(screen.getByRole("region", { name: "la bibliothèque" })).toHaveClass("glass");
  });

  it("cards that cannot load say so, with Leave still there", async () => {
    getFlashcards.mockReset().mockRejectedValue(new Error("offline"));
    open();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(en.practice.srs.loadError);
    // The shared state piece, in the card: the error colour, the card's name.
    expect(alert).toHaveClass("text-err");
    expect(screen.getByRole("region", { name: en.practice.srs.loadError })).toHaveClass("glass");
    expect(screen.getByRole("link", { name: en.exercise.leave })).toHaveAttribute("href", "/practice");
  });

  it("Retry asks for the cards again, and the card takes focus", async () => {
    const user = userEvent.setup();
    due();
    const day = await getFlashcards();
    getFlashcards.mockReset().mockRejectedValueOnce(new Error("offline")).mockResolvedValue(day);
    open();
    await screen.findByRole("alert");
    await user.click(screen.getByRole("button", { name: en.common.retry }));
    await word("la bibliothèque");
    expect(getFlashcards).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.getByRole("region", { name: "la bibliothèque" })).toHaveFocus());
  });

  it("says it is loading in one quiet line on the sky", async () => {
    getFlashcards.mockReset().mockReturnValue(new Promise(() => {}));
    open();
    const line = screen.getByText(en.common.loading);
    expect(line).toHaveAttribute("role", "status");
    expect(line).toHaveClass("text-fg");
    expect(line).toHaveAttribute("data-page-state", "loading");
  });
});
