import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { shellRoute } from "../../test/routeTable";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";

const authValue = {
  user: { username: "camille", mode: "general", target_language: "fr", preferences: { flashcard_count: 20 } },
  logout: vi.fn(),
};
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authValue }));
vi.mock("../../components/OnboardingModal", () => ({ default: () => null }));
vi.mock("../../api/progress", () => ({
  getSRSDueCards: vi.fn(),
  submitSRSReview: vi.fn(() => Promise.resolve({ data: {} })),
}));
vi.mock("../../api/media", () => ({ generateTTS: vi.fn() }));

import { getSRSDueCards, submitSRSReview } from "../../api/progress";
import Layout from "../../components/Layout";
import Surface from "../../components/shell/Surface";
import SRSReview from "../SRSReview";

const CARDS = [
  { id: 11, french: "la bibliothèque", english: "library", pronunciation: "bi.bli.jɔ.tɛk", example_sentence: "J'emprunte trois livres." },
  { id: 12, french: "le marché", english: "market", pronunciation: "", example_sentence: "" },
  { id: 13, french: "la gare", english: "station", pronunciation: "", example_sentence: "" },
];

function due(cards = CARDS) {
  getSRSDueCards.mockResolvedValue({ data: { cards, count: cards.length } });
}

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

const word = (text) => screen.findByText(text, { selector: "[data-card-front]" });
const rated = () => submitSRSReview.mock.calls.map(([id, quality]) => [id, quality]);

beforeEach(async () => {
  await i18n.changeLanguage("en");
  vi.clearAllMocks();
  // jsdom has no pointer capture.
  Element.prototype.setPointerCapture = vi.fn();
});

describe("Flashcards", () => {
  it("Space/Enter reveal, ArrowLeft/Down/Right rate 1/3/5, keys 1/2/3 rate the same", async () => {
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
    // Keys 1, 2, 3 are Again, Hard, Easy.
    await word("le pont");
    await user.keyboard(" 1");
    await word("la rue");
    await user.keyboard(" 2");
    await word("le parc");
    await user.keyboard(" 3");
    await screen.findByRole("heading", { name: en.exercise.end.title });
    expect(rated()).toEqual([[11, 1], [12, 3], [13, 5], [14, 1], [15, 3], [16, 5]]);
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
    expect(rated()).toEqual([[11, 3]]);
  });

  it("a fast double press of a rating submits once", async () => {
    const user = userEvent.setup();
    due();
    open();

    // Two clicks on Easy.
    await word("la bibliothèque");
    await user.keyboard(" ");
    const easy = within(screen.getByRole("group", { name: en.practice.srs.rate })).getByRole("button", { name: en.practice.srs.easy });
    await user.dblClick(easy);
    await word("le marché");
    expect(rated()).toEqual([[11, 5]]);

    // Two presses of the same key, then two different keys, in one tick.
    await user.keyboard(" ");
    fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    await word("la gare");
    expect(rated()).toEqual([[11, 5], [12, 5]]);
    await user.keyboard(" ");
    fireEvent.keyDown(window, { key: "3" });
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    await screen.findByRole("heading", { name: en.exercise.end.title });
    expect(rated()).toEqual([[11, 5], [12, 5], [13, 5]]);
  });

  it("focus moves to the card on reveal and after each rating, not on load", async () => {
    const user = userEvent.setup();
    due();
    open();
    await word("la bibliothèque");
    expect(document.body).toHaveFocus();
    await user.click(screen.getByRole("button", { name: en.practice.srs.reveal }));
    expect(screen.getByRole("region", { name: "la bibliothèque" })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: en.practice.srs.again }));
    await word("le marché");
    await waitFor(() => expect(screen.getByRole("region", { name: "le marché" })).toHaveFocus());
    await user.keyboard(" ");
    expect(screen.getByRole("region", { name: "le marché" })).toHaveFocus();
    await user.keyboard("3");
    await word("la gare");
    await waitFor(() => expect(screen.getByRole("region", { name: "la gare" })).toHaveFocus());
    await user.keyboard(" 2");
    // The end is a card too.
    const end = await screen.findByRole("region", { name: en.exercise.end.title });
    await waitFor(() => expect(end).toHaveFocus());
  });

  it("an English-target card with no example says to rate it after the reveal", async () => {
    const user = userEvent.setup();
    authValue.user = { ...authValue.user, target_language: "en" };
    try {
      due([{ id: 21, french: "emprunter", english: "to borrow", pronunciation: "", example_sentence: "" }]);
      open();
      await word("to borrow");
      expect(screen.queryByText(en.practice.srs.rateHint)).toBeNull();
      await user.keyboard(" ");
      expect(screen.getByText(en.practice.srs.rateHint)).toBeInTheDocument();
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
    await swipe("la bibliothèque", 120, 0); // right: Easy
    await swipe("le marché", -120, 0); // left: Again
    await swipe("la gare", 0, 120); // down: Hard
    await screen.findByRole("heading", { name: en.exercise.end.title });
    expect(rated()).toEqual([[11, 5], [12, 1], [13, 3]]);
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

  it("nothing due shows the calm empty state", async () => {
    due([]);
    open();
    expect(await screen.findByRole("heading", { name: en.practice.srs.emptyTitle })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.common.backToPractice })).toHaveAttribute("href", "/practice");
    expect(screen.getByRole("link", { name: en.practice.srs.takeQuiz })).toHaveAttribute("href", "/practice/quiz/random");
    // Leave stays, so the learner is never stuck without the menu.
    expect(screen.getByRole("link", { name: en.exercise.leave })).toHaveAttribute("href", "/practice");
  });

  it("the end shows the summary with Again and Back to Practice", async () => {
    const user = userEvent.setup();
    due();
    open();
    await word("la bibliothèque");
    await user.keyboard(" 3"); // Easy: right
    await word("le marché");
    await user.keyboard(" 2"); // Hard: to review
    await word("la gare");
    await user.keyboard(" 1"); // Again: to review
    await screen.findByRole("heading", { name: en.exercise.end.title });
    expect(screen.getByText("1 of 3 right")).toBeInTheDocument();
    expect(screen.getByText("2 to review")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.common.backToPractice })).toHaveAttribute("href", "/practice");

    // Again restarts the due queue: the cards are asked for anew, on the same
    // address (no remount on the location), and the new card takes focus.
    expect(getSRSDueCards).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("button", { name: en.exercise.end.again }));
    await word("la bibliothèque");
    expect(getSRSDueCards).toHaveBeenCalledTimes(2);
    expect(screen.getByText("0 of 3")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("region", { name: "la bibliothèque" })).toHaveFocus());
    // The new round counts from zero: one Easy is one of one right.
    await user.keyboard(" 3");
    await word("le marché");
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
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
    }
    expect(JSON.stringify(fr.practice.srs)).not.toMatch(/\bvous\b|\bvotre\b|\bvos\b/i);
  });

  it("sits on the sky with focus chrome", async () => {
    // App.jsx: the route declares <Surface sky focus>, outside the column group.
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
    getSRSDueCards.mockRejectedValue(new Error("offline"));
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
    getSRSDueCards.mockRejectedValueOnce(new Error("offline"));
    due();
    open();
    await screen.findByRole("alert");
    await user.click(screen.getByRole("button", { name: en.common.retry }));
    await word("la bibliothèque");
    expect(getSRSDueCards).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(screen.getByRole("region", { name: "la bibliothèque" })).toHaveFocus());
  });

  it("says it is loading in one quiet line on the sky", async () => {
    getSRSDueCards.mockReturnValue(new Promise(() => {}));
    open();
    const line = screen.getByRole("status");
    expect(line).toHaveTextContent(en.common.loading);
    expect(line).toHaveClass("text-fg");
    expect(line).toHaveAttribute("data-page-state", "loading");
  });

  it("a rating that cannot be saved says so", async () => {
    const user = userEvent.setup();
    due();
    submitSRSReview.mockRejectedValueOnce(new Error("offline"));
    open();
    await word("la bibliothèque");
    await user.keyboard(" 3");
    await waitFor(() => expect(screen.getByText(en.practice.srs.saveError)).toBeInTheDocument());
  });
});
