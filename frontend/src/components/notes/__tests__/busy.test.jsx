import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import "../../../i18n";
import en from "../../../locales/en.json";

const h = vi.hoisted(() => ({
  addNoteToSrs: vi.fn(),
  generateNoteQuiz: vi.fn(),
  askNote: vi.fn(),
}));
vi.mock("../../../api/notes", () => ({
  addNoteToSrs: h.addNoteToSrs,
  generateNoteQuiz: h.generateNoteQuiz,
  askNote: h.askNote,
}));
vi.mock("../../../contexts/ToastContext", () => ({ useToast: () => ({ showToast: vi.fn() }) }));

import NoteActions from "../NoteActions";
import NoteAssistant from "../NoteAssistant";

// A promise the test settles by hand, to hold an action busy.
function pending() {
  let settle;
  const promise = new Promise((resolve, reject) => {
    settle = { resolve, reject };
  });
  return { promise, ...settle };
}

const actions = () =>
  render(
    <MemoryRouter>
      <NoteActions noteId={3} />
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.clearAllMocks();
});

describe("NoteActions while busy", () => {
  it("Add to flashcards keeps focus while it works, sends once, and announces a failure", async () => {
    const user = userEvent.setup();
    const call = pending();
    h.addNoteToSrs.mockReturnValue(call.promise);
    actions();
    await user.click(screen.getByRole("button", { name: en.ourNotes.actions.addToSrs }));
    const busy = screen.getByRole("button", { name: en.ourNotes.actions.addingToSrs });
    expect(busy).toHaveAttribute("aria-disabled", "true");
    expect(busy).not.toBeDisabled();
    expect(busy).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(h.addNoteToSrs).toHaveBeenCalledTimes(1);
    call.reject(new Error("offline"));
    expect(await screen.findByRole("alert")).toHaveTextContent(en.ourNotes.actions.srsError);
    const back = screen.getByRole("button", { name: en.ourNotes.actions.addToSrs });
    expect(back).not.toHaveAttribute("aria-disabled");
    expect(back).toHaveFocus();
  });

  it("Make a quiz keeps focus while it works, sends once, and announces a failure", async () => {
    const user = userEvent.setup();
    const call = pending();
    h.generateNoteQuiz.mockReturnValue(call.promise);
    actions();
    await user.click(screen.getByRole("button", { name: en.ourNotes.actions.generateQuiz }));
    const busy = screen.getByRole("button", { name: en.ourNotes.actions.generatingQuiz });
    expect(busy).toHaveAttribute("aria-disabled", "true");
    expect(busy).not.toBeDisabled();
    expect(busy).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(h.generateNoteQuiz).toHaveBeenCalledTimes(1);
    call.reject(new Error("offline"));
    expect(await screen.findByRole("alert")).toHaveTextContent(en.ourNotes.actions.quizError);
    expect(screen.getByRole("button", { name: en.ourNotes.actions.generateQuiz })).toHaveFocus();
  });
});

describe("NoteAssistant while busy", () => {
  it("Ask keeps focus while it works, sends once, and announces a failure", async () => {
    const user = userEvent.setup();
    const call = pending();
    h.askNote.mockReturnValue(call.promise);
    render(<NoteAssistant noteId={3} />);
    await user.type(screen.getByRole("textbox"), "How do I use unwind?");
    await user.click(screen.getByRole("button", { name: en.ourNotes.assistant.askButton }));
    const busy = screen.getByRole("button", { name: en.ourNotes.assistant.thinking });
    expect(busy).toHaveAttribute("aria-disabled", "true");
    expect(busy).not.toBeDisabled();
    expect(busy).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(h.askNote).toHaveBeenCalledTimes(1);
    call.reject(new Error("offline"));
    expect(await screen.findByRole("alert")).toHaveTextContent(en.ourNotes.assistant.errorToast);
    expect(screen.getByRole("button", { name: en.ourNotes.assistant.askButton })).toHaveFocus();
  });

  it("the question field keeps focus while Cmd Enter's question is asked, and cannot be changed", async () => {
    const user = userEvent.setup();
    const call = pending();
    h.askNote.mockReturnValue(call.promise);
    render(<NoteAssistant noteId={3} />);
    const field = screen.getByRole("textbox");
    await user.type(field, "Is a getaway long?");
    await user.keyboard("{Meta>}{Enter}{/Meta}");
    expect(h.askNote).toHaveBeenCalledTimes(1);
    expect(field).not.toBeDisabled();
    expect(field).toHaveAttribute("readonly");
    expect(field).toHaveFocus();
    await user.keyboard("{Meta>}{Enter}{/Meta}");
    expect(h.askNote).toHaveBeenCalledTimes(1);
    call.resolve({ data: { answer: "Short, a few days." } });
    expect(await screen.findByText("Short, a few days.")).toBeInTheDocument();
    expect(field).not.toHaveAttribute("readonly");
    expect(field).toHaveFocus();
  });
});
