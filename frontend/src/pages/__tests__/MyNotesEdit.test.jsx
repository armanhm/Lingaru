import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { useEffect } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import {
  createMyNote,
  deleteMyNote,
  getMyNote,
  runMyNoteAIAction,
  updateMyNote,
} from "../../api/myNotes";
import Surface from "../../components/shell/Surface";
import { shellRoute } from "../../test/routeTable";
import MyNotesEdit from "../MyNotesEdit";

const h = vi.hoisted(() => ({ showToast: null }));

vi.mock("../../api/myNotes", () => ({
  createMyNote: vi.fn(),
  deleteMyNote: vi.fn(),
  getMyNote: vi.fn(),
  runMyNoteAIAction: vi.fn(),
  updateMyNote: vi.fn(),
}));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user: { target_language: "fr" } }) }));
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => ({ showToast: h.showToast }) }));
vi.mock("../../components/notes/AIResultModal", () => ({
  default: ({ aiText }) => <div data-testid="ai-result">{aiText}</div>,
}));

const NOTE = {
  id: 7,
  title: "Les accords du participe passé",
  kind: "grammar",
  body_markdown: "Avec avoir, on accorde avec le complément placé avant.",
  tags: ["participe"],
  language: "fr",
  is_favorite: false,
  is_public: false,
  updated_at: "2026-12-18T09:00:00Z",
};

// What App.jsx declares at the two editor routes, plus a stand-in for the
// list and a line that shows where the router is.
function Where() {
  return <p data-testid="where">{useLocation().pathname}</p>;
}

// Moves the router from the test, as a link elsewhere in the app would.
const router = { navigate: null };
const go = (path) => router.navigate(path);
function Go() {
  const navigate = useNavigate();
  useEffect(() => {
    router.navigate = navigate;
  }, [navigate]);
  return null;
}

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/my-notes/new" element={<Surface sky><MyNotesEdit key="my-note-editor" /></Surface>} />
        <Route path="/my-notes/:id" element={<Surface sky><MyNotesEdit key="my-note-editor" /></Surface>} />
        <Route path="/my-notes" element={<p>My notes stand-in</p>} />
      </Routes>
      <Where />
      <Go />
    </MemoryRouter>,
  );
}

// Lets the mocked requests' promises settle.
const settle = () => act(async () => {});
const advance = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));
// Only the debounce's clock is faked; the rest of the page runs as usual.
const fakeTimeouts = () => vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

const titleField = () => screen.getByLabelText(en.myNotes.edit.titleLabel);
const bodyField = () => screen.getByRole("textbox", { name: en.myNotes.edit.bodyLabel });

async function renderNote() {
  const view = renderAt("/my-notes/7");
  await settle();
  expect(titleField()).toHaveValue(NOTE.title);
  return view;
}

beforeEach(async () => {
  h.showToast = vi.fn();
  for (const fn of [createMyNote, deleteMyNote, getMyNote, runMyNoteAIAction, updateMyNote]) fn.mockReset();
  getMyNote.mockResolvedValue({ data: NOTE });
  updateMyNote.mockImplementation((id, payload) =>
    Promise.resolve({ data: { ...NOTE, ...payload, id, updated_at: "2026-12-18T09:05:00Z" } }),
  );
  createMyNote.mockImplementation((payload) =>
    Promise.resolve({ data: { ...payload, id: 41, updated_at: "2026-12-18T09:05:00Z" } }),
  );
  deleteMyNote.mockResolvedValue({});
  await i18n.changeLanguage("en");
});

afterEach(() => {
  delete navigator.clipboard;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("MyNotesEdit", () => {
  it("declares the sky at both routes", () => {
    for (const p of ["my-notes/new", "my-notes/:id"]) {
      expect(shellRoute(p)).toEqual({
        element: '<Surface sky><MyNotesEdit key="my-note-editor" /></Surface>',
        inGroup: false,
      });
    }
  });

  it("autosaves a new note once and moves to its address without remounting", async () => {
    fakeTimeouts();
    renderAt("/my-notes/new");
    expect(screen.getByRole("heading", { level: 1, name: en.myNotes.edit.newTitle })).toBeInTheDocument();
    const title = titleField();
    title.focus();
    fireEvent.change(title, { target: { value: "Le subjonctif" } });
    await advance(1199);
    expect(createMyNote).not.toHaveBeenCalled();
    await advance(1);
    await settle();
    expect(createMyNote).toHaveBeenCalledTimes(1);
    expect(createMyNote).toHaveBeenCalledWith({
      title: "Le subjonctif",
      kind: "freeform",
      body_markdown: "",
      tags: [],
      language: "fr",
      is_favorite: false,
      is_public: false,
    });
    expect(screen.getByTestId("where")).toHaveTextContent("/my-notes/41");
    expect(getMyNote).not.toHaveBeenCalled();
    // The same field, still holding the text and the focus: nothing remounted.
    expect(titleField()).toBe(title);
    expect(title).toHaveValue("Le subjonctif");
    expect(title).toHaveFocus();
    expect(screen.getByRole("heading", { level: 1, name: en.myNotes.edit.title })).toBeInTheDocument();
    // The routine line is shown, not announced.
    expect(screen.getByText(/^Saved · /)).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("loads a note into its fields and saves an edit after the pause", async () => {
    fakeTimeouts();
    await renderNote();
    expect(getMyNote).toHaveBeenCalledWith("7");
    expect(screen.getByLabelText(en.myNotes.kindLabel)).toHaveValue("grammar");
    expect(bodyField()).toHaveValue(NOTE.body_markdown);
    expect(screen.getByRole("button", { name: "Remove participe" })).toBeInTheDocument();
    fireEvent.change(bodyField(), { target: { value: "Avec être, on accorde avec le sujet." } });
    await advance(1000);
    expect(updateMyNote).not.toHaveBeenCalled();
    await advance(200);
    await settle();
    expect(updateMyNote).toHaveBeenCalledTimes(1);
    expect(updateMyNote).toHaveBeenCalledWith(7, {
      title: NOTE.title,
      kind: "grammar",
      body_markdown: "Avec être, on accorde avec le sujet.",
      tags: ["participe"],
      language: "fr",
      is_favorite: false,
      is_public: false,
    });
  });

  it("leaving a field saves at once", async () => {
    fakeTimeouts();
    await renderNote();
    fireEvent.change(bodyField(), { target: { value: "Une règle de plus." } });
    fireEvent.blur(bodyField());
    await settle();
    expect(updateMyNote).toHaveBeenCalledTimes(1);
    expect(updateMyNote.mock.calls[0][1].body_markdown).toBe("Une règle de plus.");
  });

  it("Back saves first, then goes to the list", async () => {
    fakeTimeouts();
    await renderNote();
    fireEvent.change(titleField(), { target: { value: "Le participe passé" } });
    fireEvent.click(screen.getByRole("button", { name: en.ourNotes.detail.backToList }));
    await settle();
    expect(updateMyNote).toHaveBeenCalledTimes(1);
    expect(updateMyNote.mock.calls[0][1].title).toBe("Le participe passé");
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/my-notes$/);
    expect(screen.getByText("My notes stand-in")).toBeInTheDocument();
  });

  it("leaving the page flushes a pending save", async () => {
    fakeTimeouts();
    const { unmount } = await renderNote();
    fireEvent.change(bodyField(), { target: { value: "Écrit juste avant de partir." } });
    unmount();
    await settle();
    expect(updateMyNote).toHaveBeenCalledTimes(1);
    expect(updateMyNote.mock.calls[0][1].body_markdown).toBe("Écrit juste avant de partir.");
  });

  it("Cmd+B and Ctrl+I wrap the selection in the body", () => {
    renderAt("/my-notes/new");
    const body = bodyField();
    fireEvent.change(body, { target: { value: "un mot important" } });
    body.setSelectionRange(7, 16);
    fireEvent.keyDown(body, { key: "b", metaKey: true });
    expect(body).toHaveValue("un mot **important**");
    body.setSelectionRange(3, 6);
    fireEvent.keyDown(body, { key: "i", ctrlKey: true });
    expect(body).toHaveValue("un *mot* **important**");
  });

  it("each toolbar button edits the selection", () => {
    renderAt("/my-notes/new");
    const body = bodyField();
    const run = (name, start, end, value = "mot") => {
      fireEvent.change(body, { target: { value } });
      body.setSelectionRange(start, end);
      fireEvent.click(screen.getByRole("button", { name: en.myNotes.toolbar[name] }));
      return body.value;
    };
    expect(run("bold", 0, 3)).toBe("**mot**");
    expect(run("italic", 0, 3)).toBe("*mot*");
    expect(run("strike", 0, 3)).toBe("~~mot~~");
    expect(run("h1", 0, 3)).toBe("# mot");
    expect(run("h2", 3, 3)).toBe("mot\n## Heading 2");
    expect(run("h3", 0, 3)).toBe("### mot");
    expect(run("bullets", 0, 3)).toBe("- mot");
    expect(run("numbered", 0, 3)).toBe("1. mot");
    expect(run("quote", 0, 3)).toBe("> mot");
    expect(run("link", 0, 3)).toBe("[mot](url)");
  });

  it("another note, a new one and back each get a fresh editor", async () => {
    getMyNote.mockImplementation((id) => Promise.resolve({ data: { ...NOTE, id: Number(id), title: `Note ${id}` } }));
    fakeTimeouts();
    renderAt("/my-notes/new");
    fireEvent.change(titleField(), { target: { value: "Le subjonctif" } });
    await advance(1500);
    expect(screen.getByTestId("where")).toHaveTextContent("/my-notes/41");
    expect(getMyNote).not.toHaveBeenCalled();
    const tag = () => screen.getByLabelText(en.myNotes.tagsLabel);
    fireEvent.change(tag(), { target: { value: "brouillon" } });
    act(() => go("/my-notes/new"));
    await settle();
    expect(titleField()).toHaveValue("");
    expect(tag()).toHaveValue("");
    act(() => go("/my-notes/41"));
    await settle();
    expect(titleField()).toHaveValue("Note 41");
    act(() => go("/my-notes/9"));
    await settle();
    expect(titleField()).toHaveValue("Note 9");
  });

  it("Enter and comma add a tag in lower case; Backspace on an empty field removes the last", () => {
    renderAt("/my-notes/new");
    const field = screen.getByLabelText(en.myNotes.tagsLabel);
    fireEvent.change(field, { target: { value: "Subjonctif" } });
    fireEvent.keyDown(field, { key: "Enter" });
    expect(field).toHaveValue("");
    fireEvent.change(field, { target: { value: "Passé" } });
    fireEvent.keyDown(field, { key: "," });
    expect(screen.getByRole("button", { name: "Remove subjonctif" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove passé" })).toBeInTheDocument();
    fireEvent.keyDown(field, { key: "Backspace" });
    expect(screen.queryByRole("button", { name: "Remove passé" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remove subjonctif" }));
    expect(screen.queryByRole("button", { name: /^Remove / })).not.toBeInTheDocument();
  });

  it("favourite and sharing are switches that reach the payload; a shared note offers its link", async () => {
    const writeText = vi.fn().mockResolvedValue();
    // jsdom has no clipboard: lend one for this test (removed after each).
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    fakeTimeouts();
    await renderNote();
    const favorite = screen.getByRole("switch", { name: en.myNotes.edit.favorite });
    const share = screen.getByRole("switch", { name: en.myNotes.publicToggle });
    expect(share).toHaveAccessibleDescription(en.myNotes.publicHint);
    expect(screen.queryByRole("button", { name: en.myNotes.copyShareLink })).not.toBeInTheDocument();
    fireEvent.click(favorite);
    fireEvent.click(share);
    expect(favorite).toBeChecked();
    expect(share).toBeChecked();
    await advance(1200);
    await settle();
    expect(updateMyNote).toHaveBeenCalledTimes(1);
    expect(updateMyNote.mock.calls[0][1]).toMatchObject({ is_favorite: true, is_public: true });
    fireEvent.click(screen.getByRole("button", { name: en.myNotes.copyShareLink }));
    await settle();
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/my-notes/public/7`);
    expect(screen.getByRole("button", { name: en.myNotes.copied })).toBeInTheDocument();
  });

  it("Delete asks in a dialog, then deletes and goes to the list", async () => {
    await renderNote();
    const group = screen.getByRole("region", { name: en.myNotes.edit.deleteTitle });
    fireEvent.click(within(group).getByRole("button", { name: en.myNotes.delete }));
    const dialog = await screen.findByRole("dialog", { name: en.myNotes.deleteConfirm });
    expect(deleteMyNote).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: en.myNotes.cancel }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    fireEvent.click(within(group).getByRole("button", { name: en.myNotes.delete }));
    const again = await screen.findByRole("dialog", { name: en.myNotes.deleteConfirm });
    fireEvent.click(within(again).getByRole("button", { name: en.myNotes.delete }));
    expect(await screen.findByText("My notes stand-in")).toBeInTheDocument();
    expect(deleteMyNote).toHaveBeenCalledWith(7);
    expect(h.showToast).toHaveBeenCalledWith(en.myNotes.edit.deleted, "success");
  });

  it("a note that cannot load: the alert, Retry and a way back", async () => {
    getMyNote.mockRejectedValueOnce(new Error("net"));
    renderAt("/my-notes/7");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(en.myNotes.loadError);
    expect(screen.queryByLabelText(en.myNotes.edit.titleLabel)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.ourNotes.detail.backToList })).toHaveAttribute("href", "/my-notes");
    // The reload is a mocked promise with no timer: act() drains it. The focus
    // is still awaited, not read once: it lands in an effect after the note.
    await act(async () => fireEvent.click(screen.getByRole("button", { name: en.common.retry })));
    expect(getMyNote).toHaveBeenCalledTimes(2);
    expect(screen.getByDisplayValue(NOTE.title)).toBeInTheDocument();
    const heading = screen.getByRole("heading", { level: 1, name: en.myNotes.edit.title });
    await waitFor(() => expect(heading).toHaveFocus(), { timeout: 3000 });
  });

  it("while loading: one status line, no fields", () => {
    getMyNote.mockImplementation(() => new Promise(() => {}));
    renderAt("/my-notes/7");
    expect(screen.getByRole("status")).toHaveTextContent(en.myNotes.edit.loading);
    expect(screen.queryByLabelText(en.myNotes.edit.titleLabel)).not.toBeInTheDocument();
  });

  it("a failed save says so in the status, not as a load error", async () => {
    updateMyNote.mockRejectedValue(Object.assign(new Error("500"), { response: { data: {} } }));
    fakeTimeouts();
    await renderNote();
    fireEvent.change(titleField(), { target: { value: "Encore" } });
    fireEvent.blur(titleField());
    await settle();
    expect(screen.getByRole("alert")).toHaveTextContent(en.myNotes.edit.saveError);
    expect(screen.queryByText(en.myNotes.loadError)).not.toBeInTheDocument();
  });

  it("the groups are glass panels under one h1; dialogs sit outside them", async () => {
    runMyNoteAIAction.mockResolvedValue({ data: { result: "Un résumé en trois points." } });
    const { container } = await renderNote();
    const h1s = screen.getAllByRole("heading", { level: 1 });
    expect(h1s).toHaveLength(1);
    const groups = container.querySelectorAll("[data-settings-group]");
    expect(groups).toHaveLength(3);
    expect([...groups].map((g) => g.querySelector("h2")?.textContent)).toEqual([
      en.myNotes.edit.details,
      en.myNotes.edit.body,
      en.myNotes.edit.deleteTitle,
    ]);
    // A '# heading' in the preview sits under the page's h1.
    fireEvent.change(bodyField(), { target: { value: "# Accords\n\nLe texte." } });
    expect(screen.getAllByRole("heading", { level: 1 })).toEqual(h1s);

    // The AI menu and its result.
    fireEvent.click(screen.getByRole("button", { name: en.myNotes.ai.aiButton }));
    const menu = screen.getByRole("menu");
    expect(menu.closest("[data-settings-group]")).not.toBeNull();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: en.myNotes.ai.aiButton }));
    fireEvent.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: /Summarize/ }));
    const result = await screen.findByTestId("ai-result");
    expect(runMyNoteAIAction).toHaveBeenCalledWith(7, "summarize");
    // The edit was saved before the action ran on the stored copy.
    expect(updateMyNote).toHaveBeenCalled();
    expect(updateMyNote.mock.invocationCallOrder[0]).toBeLessThan(runMyNoteAIAction.mock.invocationCallOrder[0]);
    expect(result.closest("[data-settings-group]")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: en.myNotes.delete }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.closest("[data-settings-group]")).toBeNull();
  });

  it("a new note has no Delete group and no AI yet", () => {
    const { container } = renderAt("/my-notes/new");
    expect(container.querySelectorAll("[data-settings-group]")).toHaveLength(2);
    expect(screen.queryByRole("region", { name: en.myNotes.edit.deleteTitle })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: en.myNotes.ai.aiButton })).toBeDisabled();
  });

  it("opening a saved note sends nothing", async () => {
    // As in a browser: React batches the note's fields with the end of
    // loading into one render (the test act environment renders them apart).
    const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
    globalThis.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      // Faked timeouts that still follow real time, so waitFor polls.
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
      getMyNote.mockImplementation(() => new Promise((resolve) => setTimeout(() => resolve({ data: NOTE }), 20)));
      renderAt("/my-notes/7");
      await waitFor(() => expect(titleField()).toHaveValue(NOTE.title));
      // Past the autosave pause.
      await vi.advanceTimersByTimeAsync(5000);
      expect(updateMyNote).not.toHaveBeenCalled();
      expect(screen.queryByText(/^Saved/)).not.toBeInTheDocument();
    } finally {
      globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
    }
  });

  it("an edit taken back after it was saved is saved again", async () => {
    fakeTimeouts();
    await renderNote();
    fireEvent.change(titleField(), { target: { value: "Le participe passé" } });
    fireEvent.blur(titleField());
    await settle();
    expect(updateMyNote).toHaveBeenCalledTimes(1);
    fireEvent.change(titleField(), { target: { value: NOTE.title } });
    fireEvent.blur(titleField());
    await settle();
    expect(updateMyNote).toHaveBeenCalledTimes(2);
    expect(updateMyNote.mock.calls[1][1].title).toBe(NOTE.title);
  });

  it("Delete saves a pending edit first; nothing is saved to the deleted note", async () => {
    await renderNote();
    fireEvent.change(bodyField(), { target: { value: "Une dernière ligne." } });
    fireEvent.click(screen.getByRole("button", { name: en.myNotes.delete }));
    const dialog = await screen.findByRole("dialog", { name: en.myNotes.deleteConfirm });
    fireEvent.click(within(dialog).getByRole("button", { name: en.myNotes.delete }));
    expect(await screen.findByText("My notes stand-in")).toBeInTheDocument();
    expect(updateMyNote).toHaveBeenCalledTimes(1);
    expect(updateMyNote.mock.calls[0][1].body_markdown).toBe("Une dernière ligne.");
    expect(updateMyNote.mock.invocationCallOrder[0]).toBeLessThan(deleteMyNote.mock.invocationCallOrder[0]);
    await act(() => new Promise((resolve) => setTimeout(resolve, 1500)));
    expect(updateMyNote).toHaveBeenCalledTimes(1);
  });

  it("a deleted note whose last save failed is not saved again on the way out", async () => {
    updateMyNote.mockRejectedValue(Object.assign(new Error("500"), { response: { data: {} } }));
    await renderNote();
    fireEvent.change(bodyField(), { target: { value: "Pas encore enregistré." } });
    fireEvent.click(screen.getByRole("button", { name: en.myNotes.delete }));
    const dialog = await screen.findByRole("dialog", { name: en.myNotes.deleteConfirm });
    fireEvent.click(within(dialog).getByRole("button", { name: en.myNotes.delete }));
    expect(await screen.findByText("My notes stand-in")).toBeInTheDocument();
    await settle();
    expect(deleteMyNote).toHaveBeenCalledWith(7);
    expect(updateMyNote).toHaveBeenCalledTimes(1);
  });

  it("a failed delete says so in its own words and stays on the note", async () => {
    deleteMyNote.mockRejectedValue(new Error("500"));
    await renderNote();
    fireEvent.click(screen.getByRole("button", { name: en.myNotes.delete }));
    const dialog = await screen.findByRole("dialog", { name: en.myNotes.deleteConfirm });
    fireEvent.click(within(dialog).getByRole("button", { name: en.myNotes.delete }));
    await waitFor(() => expect(h.showToast).toHaveBeenCalledWith(en.myNotes.edit.deleteError, "error"));
    expect(screen.queryByText("My notes stand-in")).not.toBeInTheDocument();
    expect(screen.getByTestId("where")).toHaveTextContent("/my-notes/7");
  });

  it("the delete dialog and the load error speak of a note", async () => {
    const fr = (await import("../../locales/fr.json")).default;
    expect(en.myNotes.deleteConfirm).toBe("Delete this note?");
    expect(en.myNotes.loadError).toBe("Couldn't load this note.");
    expect(fr.myNotes.deleteConfirm).toBe("Supprimer cette note ?");
    expect(fr.myNotes.loadError).toBe("Impossible de charger cette note.");
    for (const lang of [en, fr]) {
      expect(lang.myNotes.edit.deleted).toBeTruthy();
      expect(lang.myNotes.edit.deleteError).toBeTruthy();
      expect(lang.myNotes.edit.deleted).not.toBe(lang.myNotes.saved);
      expect(lang.myNotes.edit.deleteError).not.toBe(lang.myNotes.loadError);
    }
  });

  it("while saving, Save stays focusable and does not save twice", async () => {
    let finish;
    updateMyNote.mockImplementation(
      (id, payload) =>
        new Promise((resolve) => {
          finish = () => resolve({ data: { ...NOTE, ...payload, id, updated_at: "2026-12-18T09:05:00Z" } });
        }),
    );
    await renderNote();
    fireEvent.change(titleField(), { target: { value: "Le participe" } });
    const save = screen.getByRole("button", { name: en.myNotes.save });
    save.focus();
    fireEvent.click(save);
    await settle();
    const saving = screen.getByRole("button", { name: en.myNotes.saving });
    expect(saving).toBe(save);
    expect(saving).toHaveAttribute("aria-disabled", "true");
    expect(saving).not.toBeDisabled();
    expect(saving).toHaveFocus();
    fireEvent.click(saving);
    await settle();
    expect(updateMyNote).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(save).not.toHaveAttribute("aria-disabled");
    expect(save).toHaveFocus();
  });

  it("an edit taken back while its save is in flight is saved again", async () => {
    let finish;
    updateMyNote.mockImplementation(
      (id, payload) =>
        new Promise((resolve) => {
          finish = () => resolve({ data: { ...NOTE, ...payload, id, updated_at: "2026-12-18T09:05:00Z" } });
        }),
    );
    fakeTimeouts();
    await renderNote();
    fireEvent.change(titleField(), { target: { value: "Le participe" } });
    await advance(1300);
    expect(updateMyNote).toHaveBeenCalledTimes(1);
    // Back to the loaded title while that save is still on its way.
    fireEvent.change(titleField(), { target: { value: NOTE.title } });
    await act(async () => finish());
    await advance(1300);
    await act(async () => finish());
    fireEvent.blur(titleField());
    await settle();
    expect(updateMyNote.mock.calls.at(-1)[1].title).toBe(NOTE.title);
  });

  it("a double click on the dialog's Delete deletes once", async () => {
    let done;
    deleteMyNote.mockImplementation(() => new Promise((resolve) => (done = () => resolve({}))));
    await renderNote();
    fireEvent.click(screen.getByRole("button", { name: en.myNotes.delete }));
    const dialog = await screen.findByRole("dialog", { name: en.myNotes.deleteConfirm });
    const confirm = within(dialog).getByRole("button", { name: en.myNotes.delete });
    fireEvent.click(confirm);
    await settle();
    expect(confirm).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(confirm);
    await settle();
    expect(deleteMyNote).toHaveBeenCalledTimes(1);
    await act(async () => done());
    expect(await screen.findByText("My notes stand-in")).toBeInTheDocument();
  });

  it("a link that cannot be copied says so in its own words", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    getMyNote.mockResolvedValue({ data: { ...NOTE, is_public: true } });
    await renderNote();
    fireEvent.click(screen.getByRole("button", { name: en.myNotes.copyShareLink }));
    await waitFor(() => expect(h.showToast).toHaveBeenCalledWith(en.myNotes.edit.copyError, "error"));
    expect(en.myNotes.edit.copyError).toBeTruthy();
  });

  it("a note created after its editor closed does not keep the next note's editor open", async () => {
    let finishCreate;
    createMyNote.mockImplementation(
      (payload) =>
        new Promise((resolve) => {
          finishCreate = () => resolve({ data: { ...payload, id: 41, updated_at: "2026-12-18T09:05:00Z" } });
        }),
    );
    getMyNote.mockImplementation((id) => Promise.resolve({ data: { ...NOTE, id: Number(id), title: `Note ${id}` } }));
    renderAt("/my-notes/new");
    fireEvent.change(titleField(), { target: { value: "Le subjonctif" } });
    // Leaving for note 9 closes the new note's editor; its last words still go out.
    act(() => go("/my-notes/9"));
    await settle();
    expect(createMyNote).toHaveBeenCalledTimes(1);
    expect(titleField()).toHaveValue("Note 9");
    // A half-typed tag on note 9: state of this editor only.
    fireEvent.change(screen.getByLabelText(en.myNotes.tagsLabel), { target: { value: "brouillon" } });
    await act(async () => finishCreate());
    await settle();
    expect(screen.getByTestId("where")).toHaveTextContent("/my-notes/9");
    // Opening the created note later gets a fresh editor, not note 9's.
    act(() => go("/my-notes/41"));
    await settle();
    expect(titleField()).toHaveValue("Note 41");
    expect(screen.getByLabelText(en.myNotes.tagsLabel)).toHaveValue("");
  });

  it("the notes copy speaks of notes, not sessions", async () => {
    const fr = (await import("../../locales/fr.json")).default;
    for (const lang of [en, fr]) {
      for (const key of ["publicHint", "untitled", "newSession", "emptyTitle", "bodyPlaceholder", "deleteConfirm", "loadError"]) {
        expect(lang.myNotes[key], key).not.toMatch(/session/i);
        expect(lang.myNotes[key], key).toMatch(/note/i);
      }
      for (const [key, text] of [
        ["ai.aiActionRequiresSave", lang.myNotes.ai.aiActionRequiresSave],
        ["public.signUp", lang.myNotes.public.signUp],
      ]) {
        expect(text, key).not.toMatch(/session/i);
        expect(text, key).toMatch(/note/i);
      }
      expect(lang.myNotes.edit.copyError).not.toBe(lang.myNotes.loadError);
    }
  });
});
