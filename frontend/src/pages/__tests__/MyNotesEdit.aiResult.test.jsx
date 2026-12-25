import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import en from "../../locales/en.json";
import { getMyNote, runMyNoteAIAction, updateMyNote } from "../../api/myNotes";

/*
 * The AI's answer to a note comes after a wait, so it can appear while the
 * learner is elsewhere: in the text, or in a panel of the left menu. The real
 * editor, answer and shell together.
 */

const auth = { user: { username: "ada", mode: "general", target_language: "fr", preferences: { menu_position: "left" } }, logout: vi.fn() };
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("../../hooks/useFlashcardOutbox", () => ({ useSendFlashcardAnswers: vi.fn() }));
vi.mock("../../api/myNotes", () => ({
  createMyNote: vi.fn(),
  deleteMyNote: vi.fn(),
  getMyNote: vi.fn(),
  runMyNoteAIAction: vi.fn(),
  updateMyNote: vi.fn(),
}));

import Layout from "../../components/Layout";
import Surface from "../../components/shell/Surface";
import MyNotesEdit from "../MyNotesEdit";

const NOTE = {
  id: 7,
  title: "Le marché",
  kind: "vocabulary",
  body_markdown: "Une botte de radis.",
  tags: [],
  language: "fr",
  is_favorite: false,
  is_public: false,
  updated_at: "2026-12-18T09:00:00Z",
};
const words = en.myNotes.ai;

const body = () => screen.getByRole("textbox", { name: en.myNotes.edit.bodyLabel, hidden: true });
const answer = () => screen.queryByRole("dialog", { name: words.actions.summarize });
const read = () => screen.getByRole("button", { name: en.shell.places.read, hidden: true });
const panel = () => document.querySelector(".side-panel");

let arrive;
// The note, with the cursor in its text and a summary asked for.
async function askForSummary() {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={["/my-notes/7"]}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/my-notes/:id" element={<Surface sky><MyNotesEdit /></Surface>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
  await user.click(await screen.findByRole("textbox", { name: en.myNotes.edit.bodyLabel }));
  await user.click(screen.getByRole("button", { name: words.aiButton }));
  await user.click(screen.getByRole("menuitem", { name: new RegExp(words.actions.summarize) }));
  await waitFor(() => expect(runMyNoteAIAction).toHaveBeenCalledWith(7, "summarize"));
  return user;
}
const theAnswerComes = () => act(async () => arrive({ data: { result: "Un petit marché." } }));

beforeEach(() => {
  localStorage.clear();
  getMyNote.mockReset().mockResolvedValue({ data: NOTE });
  updateMyNote.mockReset().mockImplementation((id, payload) => Promise.resolve({ data: { ...NOTE, ...payload } }));
  runMyNoteAIAction.mockReset().mockReturnValue(new Promise((resolve) => (arrive = resolve)));
  window.matchMedia = vi.fn((query) => ({
    matches: query.includes("min-width"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(() => {
  delete window.matchMedia;
  for (const name of ["data-menu", "data-menu-side", "data-menu-moving"]) document.documentElement.removeAttribute(name);
});

describe("The AI's answer to a note", () => {
  it("is a dialog named by what was asked, and takes the focus itself, not one of its buttons", async () => {
    await askForSummary();
    expect(body()).toHaveFocus();
    await theAnswerComes();
    expect(answer()).toHaveAttribute("aria-modal", "true");
    expect(within(answer()).getByText("Un petit marché.")).toBeInTheDocument();
    // On a button, a key meant for the text would throw the answer away.
    expect(answer()).toHaveFocus();
  });

  it("keeps Tab inside, and gives the focus back to the text when it goes", async () => {
    const user = await askForSummary();
    await theAnswerComes();
    const buttons = within(answer()).getAllByRole("button");
    expect(buttons).toHaveLength(4);
    // The two texts are stops too: long ones scroll, and the arrow keys do that.
    const texts = [words.original, words.aiResult].map((name) => within(answer()).getByRole("region", { name }));
    for (const el of [buttons[0], ...texts, ...buttons.slice(1), buttons[0]]) {
      await user.tab();
      expect(el).toHaveFocus();
    }
    await user.keyboard("{Escape}");
    expect(answer()).toBeNull();
    await waitFor(() => expect(body()).toHaveFocus());
  });

  it("closes a panel of the menu opened meanwhile, so one Escape closes one thing", async () => {
    const user = await askForSummary();
    await user.click(read());
    expect(panel()).not.toBeNull();
    await theAnswerComes();
    expect(panel()).toBeNull();
    expect(document.querySelector("[data-menu-beside]")).toBeNull();
    expect(answer()).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(answer()).toBeNull();
    // Back to the place the learner was at.
    await waitFor(() => expect(read()).toHaveFocus());
  });

  it("an element that is gone gets no focus back: a row of the panel it closed", async () => {
    const user = await askForSummary();
    await user.click(read());
    await user.tab();
    expect(panel().contains(document.activeElement)).toBe(true);
    await theAnswerComes();
    expect(panel()).toBeNull();
    expect(answer()).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(answer()).toBeNull();
  });

  it("asked for with the keyboard, it gives the focus back to the AI button, and so does Escape in the menu", async () => {
    const user = await askForSummary();
    await theAnswerComes();
    await user.keyboard("{Escape}");
    const opener = screen.getByRole("button", { name: words.aiButton });
    opener.focus();
    await user.keyboard("{Enter}");
    await user.tab();
    expect(screen.getByRole("menu")).toContainElement(document.activeElement);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(opener).toHaveFocus();

    await user.keyboard("{Enter}");
    await user.tab();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(runMyNoteAIAction).toHaveBeenCalledTimes(2));
    await theAnswerComes();
    expect(answer()).toHaveFocus();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(opener).toHaveFocus());
  });

  it("a press beside it discards it, a press inside does not; Replace and Insert below still work", async () => {
    const user = await askForSummary();
    await theAnswerComes();
    await user.click(within(answer()).getByText("Un petit marché."));
    expect(answer()).not.toBeNull();
    await user.click(answer().parentElement);
    expect(answer()).toBeNull();
    expect(body()).toHaveValue(NOTE.body_markdown);

    await user.click(screen.getByRole("button", { name: words.aiButton }));
    await user.click(screen.getByRole("menuitem", { name: new RegExp(words.actions.summarize) }));
    await user.click(await screen.findByRole("button", { name: words.insertBelow }));
    expect(answer()).toBeNull();
    expect(body()).toHaveValue(`${NOTE.body_markdown}\n\nUn petit marché.`);

    await user.click(screen.getByRole("button", { name: words.aiButton }));
    await user.click(screen.getByRole("menuitem", { name: new RegExp(words.actions.summarize) }));
    await user.click(await screen.findByRole("button", { name: words.replace }));
    expect(answer()).toBeNull();
    expect(body()).toHaveValue("Un petit marché.");
  });
});
