import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// The note's date is a day, not an instant: pinned west of UTC (before any
// Date is made), the date test fails if the day is read as UTC midnight,
// wherever the tests run. Each test file runs in its own process.
vi.hoisted(() => {
  process.env.TZ = "America/Toronto";
});

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { shellRoute } from "../../test/routeTable";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";

const h = vi.hoisted(() => ({
  getNote: vi.fn(),
  generateTTS: vi.fn(),
  addNoteToSrs: vi.fn(),
  generateNoteQuiz: vi.fn(),
  user: { target_language: "en" },
}));
vi.mock("../../api/notes", () => ({
  getNote: h.getNote,
  addNoteToSrs: h.addNoteToSrs,
  generateNoteQuiz: h.generateNoteQuiz,
  askNote: vi.fn(),
}));
vi.mock("../../api/media", () => ({ generateTTS: h.generateTTS }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("../../components/notes/NoteAssistant", () => ({
  default: ({ noteId }) => <div data-testid="assistant">assistant for {noteId}</div>,
}));

import OurNotesDetail from "../OurNotesDetail";

// A made-up note.
const NOTE = {
  id: 3,
  note_number: 14,
  date: "2026-11-02",
  title: "Weekend plans",
  words: [
    { id: 1, word: "to unwind", definition: "to relax after work", example: "Lena unwinds with a long walk.", order: 1 },
    { id: 2, word: "a getaway", definition: "a short holiday", example: "", order: 2 },
  ],
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/our-notes/3"]}>
      <Routes>
        <Route path="/our-notes/:id" element={<OurNotesDetail />} />
      </Routes>
    </MemoryRouter>,
  );
}

const notFound = () => Object.assign(new Error("not found"), { response: { status: 404, data: {} } });
const failed = () => Object.assign(new Error("server"), { response: { status: 500, data: { detail: "Boom" } } });

beforeEach(() => {
  vi.clearAllMocks();
  h.user = { target_language: "en" };
  h.getNote.mockResolvedValue({ data: structuredClone(NOTE) });
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("OurNotesDetail", () => {
  it("sits on the sky as a Reading page", () => {
    expect(shellRoute("our-notes/:id")).toEqual({ element: "<Surface sky><OurNotesDetail /></Surface>", inGroup: false });
  });

  it("shows the note's number as the title, its date, and a way back to the list", async () => {
    renderPage();
    const title = await screen.findByRole("heading", { level: 1, name: "Note 14" });
    const sheet = title.closest("[data-reading-sheet]");
    expect(sheet).not.toBeNull();
    expect(within(sheet.querySelector("[data-reading-meta]")).getByText("November 2, 2026")).toBeInTheDocument();
    expect(within(sheet).getByText("Weekend plans")).toBeInTheDocument();
    expect(within(sheet).getByRole("link", { name: en.ourNotes.detail.backToList })).toHaveAttribute("href", "/our-notes");
    expect(h.getNote).toHaveBeenCalledWith("3");
  });

  it("writes the date in the interface language, as the notes list does", async () => {
    await i18n.changeLanguage("fr");
    renderPage();
    const title = await screen.findByRole("heading", { level: 1 });
    const meta = title.closest("[data-reading-sheet]").querySelector("[data-reading-meta]");
    expect(within(meta).getByText("2 novembre 2026")).toBeInTheDocument();
  });

  it("lists each word with its definition and example", async () => {
    renderPage();
    const list = await screen.findByRole("list", { name: en.ourNotes.detail.vocabulary });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByText("to unwind")).toHaveAttribute("lang", "en");
    expect(within(items[0]).getByText("to relax after work")).toBeInTheDocument();
    expect(within(items[0]).getByText("Lena unwinds with a long walk.")).toBeInTheDocument();
    // A play button for the word and one for its example.
    expect(within(items[0]).getAllByRole("button")).toHaveLength(2);
    expect(within(items[1]).getByText("a getaway")).toBeInTheDocument();
    expect(within(items[1]).getAllByRole("button")).toHaveLength(1);
  });

  it("links to reviewing this note", async () => {
    renderPage();
    await screen.findByRole("heading", { level: 1 });
    const tools = screen.getByRole("group", { name: en.reading.tools });
    expect(within(tools).getByRole("link", { name: en.ourNotes.review.ctaSingleNote })).toHaveAttribute("href", "/our-notes/review/3");
  });

  it("keeps the note's actions and its assistant", async () => {
    renderPage();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByRole("button", { name: en.ourNotes.actions.addToSrs })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: en.ourNotes.actions.generateQuiz })).toBeInTheDocument();
    expect(screen.getByTestId("assistant")).toHaveTextContent("assistant for 3");
  });

  it("a failed action says so in one error line", async () => {
    const user = userEvent.setup();
    h.addNoteToSrs.mockRejectedValue(new Error("offline"));
    renderPage();
    await user.click(await screen.findByRole("button", { name: en.ourNotes.actions.addToSrs }));
    const line = await screen.findByText(en.ourNotes.actions.srsError);
    expect(line).toHaveClass("text-err");
    expect(h.addNoteToSrs).toHaveBeenCalledWith(3);
  });

  it("opens a French note: its title, its words in French and their meaning in English", async () => {
    const user = userEvent.setup();
    h.user = { target_language: "fr" };
    h.generateTTS.mockRejectedValue(new Error("no sound here"));
    h.getNote.mockResolvedValue({
      data: {
        id: 3,
        note_number: 6,
        date: null,
        title: "Au bureau",
        words: [
          { id: 1, word: "être débordé", definition: "Avoir trop de travail : trop !", english: "to be snowed under : busy", example: "Tu es débordée ?", order: 0 },
        ],
      },
    });
    renderPage();
    const title = await screen.findByRole("heading", { level: 1, name: "Au bureau" });
    expect(within(title).getByText("Au bureau")).toHaveAttribute("lang", "fr");
    const sheet = title.closest("[data-reading-sheet]");
    expect(within(sheet).getAllByText("Au bureau")).toHaveLength(1);
    expect(sheet.querySelector("[data-reading-meta]")).toBeNull();
    const [item] = within(screen.getByRole("list", { name: en.ourNotes.detail.vocabulary })).getAllByRole("listitem");
    expect(within(item).getByText("être débordé")).toHaveAttribute("lang", "fr");
    expect(within(item).getByText("Avoir trop de travail : trop !")).toHaveAttribute("lang", "fr");
    // The French signs stay with their word; the English line and the voice get the text as written.
    expect(item.textContent).toContain("Avoir trop de travail\u00a0: trop\u00a0!");
    expect(item.textContent).toContain("Tu es débordée\u00a0?");
    expect(item.textContent).toContain("to be snowed under : busy");
    expect(within(item).getByText("to be snowed under : busy")).toHaveAttribute("lang", "en");
    expect(within(item).getByText("Tu es débordée ?").closest("[lang]")).toHaveAttribute("lang", "fr");
    for (const play of within(item).getAllByRole("button")) await user.click(play);
    expect(h.generateTTS.mock.calls).toEqual([["être débordé", "fr"], ["Tu es débordée ?", "fr"]]);
    expect(screen.getByRole("button", { name: en.ourNotes.actions.addToSrs })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: en.ourNotes.actions.generateQuiz })).toBeInTheDocument();
    expect(screen.getByTestId("assistant")).toHaveTextContent("assistant for 3");
  });

  it("plays an English note in an English voice", async () => {
    const user = userEvent.setup();
    h.generateTTS.mockRejectedValue(new Error("no sound here"));
    renderPage();
    const list = await screen.findByRole("list", { name: en.ourNotes.detail.vocabulary });
    await user.click(within(list).getAllByRole("button")[0]);
    expect(h.generateTTS).toHaveBeenCalledWith("to unwind", "en");
  });

  it("says not found for a 404, with a way back", async () => {
    h.getNote.mockRejectedValue(notFound());
    renderPage();
    const line = await screen.findByText(en.ourNotes.detail.notFound);
    const state = line.closest("[data-page-state]");
    expect(state).toHaveAttribute("data-page-state", "empty");
    expect(within(state).getByRole("link", { name: en.ourNotes.detail.backToList })).toHaveAttribute("href", "/our-notes");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows an error with Retry for any other failure, and loads on Retry", async () => {
    const user = userEvent.setup();
    h.getNote.mockRejectedValueOnce(failed());
    renderPage();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(en.ourNotes.detail.error);
    expect(alert.closest("[data-page-state]")).toHaveAttribute("data-page-state", "error");
    expect(screen.queryByText("Boom")).toBeNull();
    await user.click(screen.getByRole("button", { name: en.common.retry }));
    const title = await screen.findByRole("heading", { level: 1, name: "Note 14" });
    expect(title).toHaveFocus();
    expect(h.getNote).toHaveBeenCalledTimes(2);
  });

  it("says it is loading, in one quiet line on the sheet", () => {
    h.getNote.mockReturnValue(new Promise(() => {}));
    renderPage();
    const line = screen.getByRole("status");
    expect(line).toHaveAttribute("data-page-state", "loading");
    expect(line.closest("[data-reading-sheet]")).not.toBeNull();
  });

  it("has French strings with the same keys and no em-dash", () => {
    const keys = (o, prefix = "") =>
      Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]));
    expect(keys(fr.ourNotes).sort()).toEqual(keys(en.ourNotes).sort());
    expect(keys(fr.lesson).sort()).toEqual(keys(en.lesson).sort());
    const dash = String.fromCodePoint(0x2014);
    for (const ns of [en.ourNotes, fr.ourNotes, en.lesson, fr.lesson]) {
      expect(JSON.stringify(ns)).not.toContain(dash);
    }
    expect(fr.ourNotes.detail.error).toBeTruthy();
    expect(fr.ourNotes.detail.error).not.toBe(en.ourNotes.detail.error);
    expect(fr.lesson.listenReading).toBeTruthy();
    expect(fr.lesson.listenReading).not.toBe(en.lesson.listenReading);
  });

  it("is in French when the language is French", async () => {
    await i18n.changeLanguage("fr");
    renderPage();
    expect(await screen.findByRole("heading", { level: 1, name: "Note 14" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: fr.ourNotes.review.ctaSingleNote })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: fr.ourNotes.detail.backToList })).toBeInTheDocument();
  });
});
