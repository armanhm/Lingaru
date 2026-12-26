import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// A note's date is a day, not an instant: pinned west of UTC (before any
// Date is made), the date test fails if the day is read as UTC midnight.
vi.hoisted(() => {
  process.env.TZ = "America/Toronto";
});

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { shellRoute } from "../../test/routeTable";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";

const h = vi.hoisted(() => ({ listNotes: vi.fn(), user: { target_language: "en" } }));
vi.mock("../../api/notes", () => ({ listNotes: h.listNotes }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user: h.user }) }));

import OurNotes from "../OurNotes";

// Made-up notes, out of order on purpose.
const NOTES = [
  { id: 30, note_number: 3, date: "2026-11-04", word_count: 12 },
  { id: 10, note_number: 1, date: "2026-11-02", word_count: 15 },
  { id: 20, note_number: 2, date: null, vocabulary: [{}, {}, {}] },
];

const renderPage = () =>
  render(
    <MemoryRouter>
      <OurNotes />
    </MemoryRouter>,
  );

const list = () => screen.findByRole("list", { name: "The notes" });

beforeEach(() => {
  vi.clearAllMocks();
  h.user = { target_language: "en" };
  h.listNotes.mockResolvedValue({ data: { results: NOTES.map((n) => ({ ...n })) } });
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("OurNotes", () => {
  it("sits on the sky as a Library page", async () => {
    expect(shellRoute("our-notes")).toEqual({ element: "<Surface sky><OurNotes /></Surface>", inGroup: false });
    const { container } = renderPage();
    await list();
    expect(container.firstChild).toHaveClass("max-w-6xl");
    const header = screen.getByRole("heading", { level: 1, name: "Our Notes" }).closest("header");
    expect(within(header).getByText("Read")).toBeInTheDocument();
    expect(within(header).getByText(en.ourNotes.pageSubtitle)).toBeInTheDocument();
  });

  it("lists the notes in number order as tiles with date and word count", async () => {
    renderPage();
    const links = within(await list()).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/our-notes/10", "/our-notes/20", "/our-notes/30"]);
    expect(links[0]).toHaveAccessibleName("Note 1 November 2, 2026 · 15 words");
    expect(links[1]).toHaveAccessibleName("Note 2 3 words");
    expect(links[2]).toHaveAccessibleName("Note 3 November 4, 2026 · 12 words");
    expect(within(links[0]).queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("says 1 word for a note with one word, in English and in French", async () => {
    h.listNotes.mockResolvedValue({ data: [{ id: 40, note_number: 4, date: null, word_count: 1 }] });
    const { unmount } = renderPage();
    expect(within(await list()).getByRole("link")).toHaveAccessibleName("Note 4 1 word");
    // The total and the tile both say it.
    expect(screen.getAllByText("1 word")).toHaveLength(2);
    unmount();
    await i18n.changeLanguage("fr");
    renderPage();
    const tiles = await screen.findByRole("list", { name: fr.ourNotes.listLabel });
    expect(within(tiles).getByRole("link")).toHaveAccessibleName("Note 4 1 mot");
  });

  it("offers Review notes with the total of words", async () => {
    renderPage();
    await list();
    expect(screen.getByText("All the notes")).toBeInTheDocument();
    expect(screen.getByText("30 words")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Review notes" })).toHaveAttribute("href", "/our-notes/review");
  });

  it("shows a learner of French the notes by their titles, in French", async () => {
    h.user = { target_language: "fr" };
    h.listNotes.mockResolvedValue({
      data: [
        { id: 52, note_number: 2, date: null, title: "Au téléphone", word_count: 14 },
        { id: 51, note_number: 1, date: null, title: "Réagir dans une conversation", word_count: 15 },
        { id: 53, note_number: 3, date: null, title: "", word_count: 12 },
      ],
    });
    renderPage();
    const links = within(await list()).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/our-notes/51", "/our-notes/52", "/our-notes/53"]);
    expect(links[0]).toHaveAccessibleName("Réagir dans une conversation 15 words");
    expect(within(links[0]).getByText("Réagir dans une conversation")).toHaveAttribute("lang", "fr");
    // A note without a title keeps its number, in the interface's language.
    expect(within(links[2]).getByText("Note 3")).not.toHaveAttribute("lang");
    expect(screen.getByText("41 words")).toBeInTheDocument();
    expect(screen.getByText(en.ourNotes.pageSubtitleFrench)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Review notes" })).toHaveAttribute("href", "/our-notes/review");
  });

  it("keeps an English note's title out of its tile", async () => {
    h.listNotes.mockResolvedValue({ data: [{ id: 4, note_number: 4, date: null, title: "Small talk", word_count: 2 }] });
    renderPage();
    const link = within(await list()).getByRole("link");
    expect(link).toHaveAccessibleName("Note 4 2 words");
    expect(link).not.toHaveTextContent("Small talk");
  });

  it("says so when there are no notes", async () => {
    h.listNotes.mockResolvedValue({ data: [] });
    renderPage();
    const line = await screen.findByText("No notes yet");
    expect(line.closest("[data-page-state]")).toHaveAttribute("data-page-state", "empty");
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Review notes" })).not.toBeInTheDocument();
  });

  it("shows an error with Retry, and loads on Retry", async () => {
    h.listNotes.mockRejectedValueOnce({ response: { data: { detail: "SERVER-DETAIL" } } });
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not load the notes.");
    expect(screen.queryByText(/SERVER-DETAIL/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(within(await list()).getAllByRole("link")).toHaveLength(3);
    expect(h.listNotes).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toHaveFocus(), { timeout: 3000 });
  });

  it("has French strings with the same keys and no em-dash", async () => {
    const keys = (o, prefix = "") =>
      Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]));
    expect(keys(fr.ourNotes).sort()).toEqual(keys(en.ourNotes).sort());
    const dash = String.fromCodePoint(0x2014);
    for (const ns of [en.ourNotes, fr.ourNotes]) expect(JSON.stringify(ns)).not.toContain(dash);
    for (const key of ["notesLabel", "listLabel", "error"]) {
      expect(fr.ourNotes[key]).toBeTruthy();
      expect(fr.ourNotes[key]).not.toBe(en.ourNotes[key]);
    }
    await i18n.changeLanguage("fr");
    renderPage();
    const tiles = await screen.findByRole("list", { name: fr.ourNotes.listLabel });
    expect(within(tiles).getAllByRole("link")[0]).toHaveAccessibleName(/^Note 1 /);
    expect(screen.getByRole("link", { name: fr.ourNotes.review.cta })).toBeInTheDocument();
  });
});
