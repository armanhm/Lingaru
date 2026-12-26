import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// A note's date is a day, not an instant: pinned west of UTC (before any
// Date is made), the date shows as that day, never the day before.
vi.hoisted(() => {
  process.env.TZ = "America/Toronto";
});

import { render, screen, within, waitFor, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { shellRoute } from "../../test/routeTable";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";

const h = vi.hoisted(() => ({
  listNotes: vi.fn(),
  getNote: vi.fn(),
  generateNoteQuiz: vi.fn(),
  user: { username: "camille", target_language: "en" },
}));
vi.mock("../../api/notes", () => ({ listNotes: h.listNotes, getNote: h.getNote, generateNoteQuiz: h.generateNoteQuiz }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user: h.user, logout: vi.fn() }) }));
vi.mock("../../components/OnboardingModal", () => ({ default: () => null }));

import Layout from "../../components/Layout";
import Surface from "../../components/shell/Surface";
import OurNotesReview from "../OurNotesReview";

// Made-up notes, out of order on purpose: in number order they are 1, 3, 5, 8.
const NOTES = [
  { id: 5, note_number: 5, date: "2026-11-05", title: "At the station", word_count: 2 },
  { id: 1, note_number: 1, date: "2026-11-01", title: "", word_count: 2 },
  { id: 8, note_number: 8, date: null, title: "", word_count: 2 },
  { id: 3, note_number: 3, date: "2026-11-03", title: "Small talk", word_count: 2 },
];
const wordsOf = (id) => [
  { id: id * 10 + 1, word: `word-${id}-a`, definition: `meaning of ${id}a`, example: `An example with ${id}a.` },
  { id: id * 10 + 2, word: `word-${id}-b`, definition: "", example: "" },
];

function Probe() {
  const location = useLocation();
  return <output data-testid="where">{location.pathname}</output>;
}

// The page as App.jsx routes it: on the sky, in focus, inside the shell.
function open(path = "/our-notes/review/3") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Probe />
      <Routes>
        <Route element={<Layout />}>
          <Route path="our-notes/review" element={<Surface sky focus><OurNotesReview /></Surface>} />
          <Route path="our-notes/review/:id" element={<Surface sky focus><OurNotesReview /></Surface>} />
          <Route path="our-notes" element={<p>The notes list</p>} />
          <Route path="our-notes/:id" element={<p>A full note</p>} />
          <Route path="practice/quiz/:lessonId" element={<p>The quiz</p>} />
          <Route path="settings/profile" element={<p>Profile</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

const where = () => screen.getByTestId("where").textContent;
// The card is named by its note line.
const card = (number) => screen.findByRole("region", { name: `Note ${number}` }, { timeout: 2000 });
const word = (text) => screen.findByText(text, {}, { timeout: 2000 });
const jumpList = () => screen.getByRole("list", { name: en.ourNotes.review.jumpTo });

beforeEach(async () => {
  await i18n.changeLanguage("en");
  vi.clearAllMocks();
  h.user = { username: "camille", target_language: "en" };
  h.listNotes.mockResolvedValue({ data: { results: NOTES.map((n) => ({ ...n })) } });
  h.getNote.mockImplementation((id) => Promise.resolve({ data: { id: Number(id), words: wordsOf(Number(id)) } }));
  // jsdom has no pointer capture.
  Element.prototype.setPointerCapture = vi.fn();
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("OurNotesReview", () => {
  it("sits on the sky in focus for both addresses", () => {
    expect(shellRoute("our-notes/review")).toEqual({
      element: "<Surface sky focus><OurNotesReview /></Surface>",
      inGroup: false,
    });
    expect(shellRoute("our-notes/review/:id")).toEqual({
      element: "<Surface sky focus><OurNotesReview /></Surface>",
      inGroup: false,
    });
  });

  it("opens the note in the address, with the bar's count", async () => {
    open("/our-notes/review/3");
    const note = await card(3);
    expect(screen.getByRole("heading", { level: 1, name: "Notes review" })).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "2 of 4" })).toBeInTheDocument();
    expect(screen.getByText("2 of 4")).toBeInTheDocument();
    const noteTitle = within(note).getByText("Small talk");
    expect(noteTitle).toHaveAttribute("lang", "en");
    expect(noteTitle.closest("p")).toHaveTextContent(/^November 3, 2026 · Small talk$/);
    expect(await within(note).findByText("word-3-a")).toBeInTheDocument();
    expect(within(note).getByText("meaning of 3a")).toBeInTheDocument();
    expect(within(note).getByText("An example with 3a.")).toBeInTheDocument();
    expect(within(note).getByText("word-3-b")).toBeInTheDocument();
    expect(h.getNote).toHaveBeenCalledWith(3);
    expect(where()).toBe("/our-notes/review/3");
    // First load moves no focus.
    expect(note).not.toHaveFocus();
    // The old rails and bottom bar are gone: each action is there once.
    expect(screen.getAllByRole("button", { name: "Shuffle" })).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Full note" })).toHaveAttribute("href", "/our-notes/3");
  });

  it("opens a note of the list at /our-notes/review, leaving the address as it is", async () => {
    open("/our-notes/review");
    await screen.findByRole("progressbar", { name: /of 4$/ });
    expect(screen.getAllByRole("region", { name: /^Note \d$/ })).toHaveLength(1);
    expect(where()).toBe("/our-notes/review");
  });

  it("ArrowRight and ArrowLeft move between notes and replace the address", async () => {
    const user = userEvent.setup();
    open("/our-notes/review/3");
    await word("word-3-a");
    // Two quick presses while the card flies off: taken once.
    await user.keyboard("{ArrowRight}{ArrowRight}");
    await word("word-5-a");
    expect(screen.getByRole("region", { name: "Note 5" })).toHaveFocus();
    expect(where()).toBe("/our-notes/review/5");
    expect(screen.getByRole("progressbar", { name: "3 of 4" })).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.getByRole("region", { name: "Note 5" })).toBeInTheDocument();
    await user.keyboard("{ArrowLeft}");
    await word("word-3-a");
    await user.keyboard("{ArrowLeft}");
    await word("word-1-a");
    expect(where()).toBe("/our-notes/review/1");
    // A move replaces the address: the list was the only entry before.
    expect(h.listNotes).toHaveBeenCalledTimes(1);
  });

  it("moves at once under reduced motion", async () => {
    const user = userEvent.setup();
    const matchMedia = vi.fn((query) => ({ matches: query.includes("reduce"), media: query, addEventListener() {}, removeEventListener() {} }));
    vi.stubGlobal("matchMedia", matchMedia);
    try {
      open("/our-notes/review/3");
      await word("word-3-a");
      await user.keyboard("{ArrowRight}");
      expect(screen.getByRole("region", { name: "Note 5" })).toHaveFocus();
      expect(where()).toBe("/our-notes/review/5");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("arrow keys still move after a button took focus", async () => {
    const user = userEvent.setup();
    open("/our-notes/review/3");
    await word("word-3-a");
    // Clicking the current note in the list moves nothing; the button keeps focus.
    const current = within(jumpList()).getByRole("button", { name: "Note 3" });
    await user.click(current);
    expect(current).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    await word("word-5-a");
    expect(where()).toBe("/our-notes/review/5");
    // The same after Shuffle took focus by keyboard.
    act(() => screen.getByRole("button", { name: "Shuffle" }).focus());
    await user.keyboard("{ArrowLeft}");
    await word("word-3-a");
    expect(where()).toBe("/our-notes/review/3");
  });

  it("at the last note Next is disabled and focus goes to the card", async () => {
    const user = userEvent.setup();
    open("/our-notes/review/5");
    await word("word-5-a");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await word("word-8-a");
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Previous" })).toBeEnabled();
    expect(screen.getByRole("region", { name: "Note 8" })).toHaveFocus();
    expect(document.body).not.toHaveFocus();
    // ArrowRight at the end does nothing.
    await user.keyboard("{ArrowRight}");
    await new Promise((r) => setTimeout(r, 400));
    expect(where()).toBe("/our-notes/review/8");
  });

  it("names the keys on Previous and Next, with a hint under them", async () => {
    open("/our-notes/review/3");
    await word("word-3-a");
    const previous = screen.getByRole("button", { name: "Previous" });
    const next = screen.getByRole("button", { name: "Next" });
    expect(previous).toHaveAttribute("aria-keyshortcuts", "ArrowLeft");
    expect(next).toHaveAttribute("aria-keyshortcuts", "ArrowRight");
    // The hint is the line after the Previous/Next row, straight on the sky.
    const hint = screen.getByText(en.ourNotes.review.hint);
    expect(hint).toHaveClass("text-small", "text-fg");
    expect(hint).not.toHaveClass("glass");
    expect(previous.parentElement.nextElementSibling).toBe(hint);
  });

  it("Escape leaves to the list", async () => {
    const user = userEvent.setup();
    open("/our-notes/review/3");
    await word("word-3-a");
    await user.keyboard("{Escape}");
    expect(await screen.findByText("The notes list")).toBeInTheDocument();
    expect(where()).toBe("/our-notes");
  });

  it("jumps to a note from the list, which marks the current one", async () => {
    const user = userEvent.setup();
    open("/our-notes/review/3");
    await word("word-3-a");
    const list = jumpList();
    expect(within(list).getAllByRole("button").map((b) => b.textContent)).toEqual(["Note 1", "Note 3", "Note 5", "Note 8"]);
    expect(within(list).getByRole("button", { name: "Note 3" })).toHaveAttribute("aria-current", "true");
    expect(within(list).getByRole("button", { name: "Note 8" })).not.toHaveAttribute("aria-current");
    await user.click(within(list).getByRole("button", { name: "Note 8" }));
    await word("word-8-a");
    expect(where()).toBe("/our-notes/review/8");
    expect(screen.getByRole("region", { name: "Note 8" })).toHaveFocus();
    expect(within(jumpList()).getByRole("button", { name: "Note 8" })).toHaveAttribute("aria-current", "true");
    expect(within(jumpList()).getByRole("button", { name: "Note 3" })).not.toHaveAttribute("aria-current");
  });

  it("shows the first 12 notes in the list and the rest on demand", async () => {
    const user = userEvent.setup();
    const many = Array.from({ length: 15 }, (_, i) => ({ id: 100 + i, note_number: i + 1, date: null, word_count: 1 }));
    h.listNotes.mockResolvedValue({ data: many });
    open("/our-notes/review/100");
    await word("word-100-a");
    expect(within(jumpList()).getAllByRole("button")).toHaveLength(12);
    await user.click(screen.getByRole("button", { name: "Show more" }));
    expect(within(jumpList()).getAllByRole("button")).toHaveLength(15);
  });

  it("generates a quiz and opens it, or says it failed", async () => {
    const user = userEvent.setup();
    h.generateNoteQuiz.mockRejectedValueOnce(new Error("boom")).mockResolvedValueOnce({ data: { lesson_id: 21 } });
    open("/our-notes/review/3");
    await word("word-3-a");
    const quiz = screen.getByRole("button", { name: "Generate practice quiz" });
    await user.click(quiz);
    expect(await screen.findByText(en.ourNotes.actions.quizError)).toHaveClass("text-err");
    expect(h.generateNoteQuiz).toHaveBeenCalledWith(3);
    await user.click(quiz);
    expect(await screen.findByText("The quiz")).toBeInTheDocument();
    expect(where()).toBe("/practice/quiz/21");
  });

  it("asks for one quiz while one is coming, and drops it after leaving", async () => {
    const user = userEvent.setup();
    let answer;
    h.generateNoteQuiz.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    open("/our-notes/review/3");
    await word("word-3-a");
    const quiz = screen.getByRole("button", { name: "Generate practice quiz" });
    await user.click(quiz);
    const busy = screen.getByRole("button", { name: en.ourNotes.actions.generatingQuiz });
    expect(busy).toHaveAttribute("aria-disabled", "true");
    expect(busy).toHaveFocus();
    await user.click(busy);
    expect(h.generateNoteQuiz).toHaveBeenCalledTimes(1);
    await user.keyboard("{Escape}");
    await screen.findByText("The notes list");
    await act(async () => answer({ data: { lesson_id: 21 } }));
    expect(where()).toBe("/our-notes");
  });

  it("reviews the French notes by their titles", async () => {
    const user = userEvent.setup();
    h.user = { username: "camille", target_language: "fr" };
    h.listNotes.mockResolvedValue({
      data: [
        { id: 1, note_number: 1, date: null, title: "Au bureau", word_count: 1 },
        { id: 2, note_number: 2, date: null, title: "Au téléphone", word_count: 1 },
      ],
    });
    h.getNote.mockImplementation((id) =>
      Promise.resolve({
        data: { id, words: [{ id: 7, word: `mot-${id}`, definition: "Un mot : court.", english: "a word", example: "Voici un mot !" }] },
      }),
    );
    open("/our-notes/review/1");
    const note = await screen.findByRole("region", { name: "Au bureau" });
    expect(within(note).getAllByText("Au bureau")).toHaveLength(1);
    expect(within(note).getByRole("heading", { name: "Au bureau" })).toHaveAttribute("lang", "fr");
    expect((await within(note).findByText("mot-1")).closest("[lang]")).toHaveAttribute("lang", "fr");
    expect(within(note).getByText("a word")).toHaveAttribute("lang", "en");
    expect(within(note).getByText("Un mot : court.").textContent).toBe("Un mot\u00a0: court.");
    expect(within(note).getByText("Voici un mot !").textContent).toBe("Voici un mot\u00a0!");
    expect(within(note).getByText("Voici un mot !").closest("[lang]")).toHaveAttribute("lang", "fr");
    await user.click(within(jumpList()).getByRole("button", { name: "Au téléphone" }));
    await word("mot-2");
    expect(screen.getByRole("region", { name: "Au téléphone" })).toHaveFocus();
    expect(where()).toBe("/our-notes/review/2");
  });

  it("says so when there are no notes", async () => {
    h.listNotes.mockResolvedValue({ data: [] });
    open("/our-notes/review");
    const line = await screen.findByText(en.ourNotes.empty);
    expect(line.closest("[data-page-state]")).toHaveAttribute("data-page-state", "empty");
    expect(screen.getByRole("link", { name: "Leave" })).toBeInTheDocument();
  });

  it("shows an error with Retry for the list and for a note", async () => {
    const user = userEvent.setup();
    h.listNotes.mockRejectedValueOnce({ response: { data: { detail: "SERVER-DETAIL" } } });
    h.getNote.mockRejectedValueOnce(new Error("boom"));
    open("/our-notes/review/3");
    expect(await screen.findByRole("alert")).toHaveTextContent(en.ourNotes.error);
    expect(screen.queryByText(/SERVER-DETAIL/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Leave" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Retry" }));

    // The list came; the note did not: its error is in the card, with its own Retry.
    const note = await card(3);
    expect(await within(note).findByRole("alert")).toHaveTextContent(en.ourNotes.review.loadError);
    expect(note).toHaveFocus();
    await user.click(within(note).getByRole("button", { name: "Retry" }));
    expect(await within(note).findByText("word-3-a")).toBeInTheDocument();
    expect(note).toHaveFocus();
    expect(h.listNotes).toHaveBeenCalledTimes(2);
    expect(h.getNote).toHaveBeenCalledTimes(2);
  });

  it("drops a note that comes back after a move", async () => {
    const user = userEvent.setup();
    const late = {};
    h.getNote.mockImplementation((id) =>
      Number(id) === 3
        ? new Promise((resolve) => { late.resolve = resolve; })
        : Promise.resolve({ data: { id: Number(id), words: wordsOf(Number(id)) } }),
    );
    open("/our-notes/review/3");
    await card(3);
    await user.keyboard("{ArrowRight}");
    await word("word-5-a");
    await act(async () => late.resolve({ data: { id: 3, words: wordsOf(3) } }));
    expect(screen.queryByText("word-3-a")).not.toBeInTheDocument();
    expect(screen.getByText("word-5-a")).toBeInTheDocument();
  });

  it("has French strings with the same keys and no em-dash", async () => {
    const keys = (o, prefix = "") =>
      Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]));
    expect(keys(fr.ourNotes).sort()).toEqual(keys(en.ourNotes).sort());
    const dash = String.fromCodePoint(0x2014);
    for (const ns of [en.ourNotes, fr.ourNotes]) expect(JSON.stringify(ns)).not.toContain(dash);
    expect(fr.ourNotes.review.title).toBeTruthy();
    expect(fr.ourNotes.review.title).not.toBe(en.ourNotes.review.title);
    // Unused keys are gone; the French speaks to the learner with "tu".
    expect(en.ourNotes.review).not.toHaveProperty("counter");
    expect(en.ourNotes.review).not.toHaveProperty("askAi");
    expect(fr.ourNotes.review.hint).toBe("Glisse ou utilise les flèches ← / →");
    expect(fr.ourNotes.actions.srsError).toContain("Réessaie.");
    expect(fr.ourNotes.assistant.errorToast).toContain("Réessaie.");
    expect(fr.kit.screens["read-notes-review"]).toBeTruthy();
    expect(en.kit.screens["read-notes-review"]).toBeTruthy();

    await i18n.changeLanguage("fr");
    open("/our-notes/review/3");
    await word("word-3-a");
    expect(screen.getByRole("heading", { level: 1, name: fr.ourNotes.review.title })).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: "2 sur 4" })).toBeInTheDocument();
    expect(screen.getByText("Small talk").closest("p")).toHaveTextContent(/^3 novembre 2026 · Small talk$/);
    expect(screen.getByRole("button", { name: fr.ourNotes.review.next })).toBeInTheDocument();
    expect(screen.getByText(fr.ourNotes.review.hint)).toBeInTheDocument();
    expect(screen.getByRole("list", { name: fr.ourNotes.review.jumpTo })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("button", { name: fr.ourNotes.actions.generateQuiz })).not.toHaveAttribute("aria-disabled"));
  });
});
