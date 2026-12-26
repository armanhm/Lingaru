import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import fr from "../../locales/fr.json";

/*
 * A French interface shows no English line: the waiting line, what a page says
 * of a message of the server (always English), and the words it puts in a note.
 */

const auth = vi.hoisted(() => ({ user: null, loading: false, login: vi.fn(), register: vi.fn() }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
const documents = vi.hoisted(() => ({ list: [] }));
vi.mock("../../api/documents", () => ({
  getDocuments: () => Promise.resolve({ data: { results: documents.list } }),
  uploadDocument: vi.fn(),
  deleteDocument: vi.fn(),
}));

import ProtectedRoute from "../../components/ProtectedRoute";
import Documents from "../Documents";
import Login from "../Login";
import MyNotesEdit from "../MyNotesEdit";
import Register from "../Register";
import { ImagePreviewBanner } from "../assistant/ComposerParts";
import { LookupStatus } from "../dictionary/LookupStatus";

const draw = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>);
const refusal = (data) => ({ response: { status: 400, data } });

beforeEach(async () => {
  auth.loading = false;
  URL.createObjectURL = vi.fn(() => "blob:picture");
  URL.revokeObjectURL = vi.fn();
  await act(() => i18n.changeLanguage("fr"));
});
afterEach(async () => {
  await act(() => i18n.changeLanguage("en"));
});

async function send(labels, button) {
  for (const label of labels) await userEvent.type(screen.getByLabelText(label), "camille@example.com");
  await userEvent.click(screen.getByRole("button", { name: button }));
  return screen.findByRole("alert");
}
const signIn = () => send([fr.auth.username, fr.auth.password], fr.auth.openNotebook);
const signUp = () =>
  send([fr.auth.username, fr.auth.email, fr.auth.newPassword, fr.auth.confirmPassword], fr.auth.startNotebook);

describe("a page in French", () => {
  it("waits in French", () => {
    auth.loading = true;
    draw(<ProtectedRoute />);
    expect(screen.getByText("Chargement…")).toBeInTheDocument();
  });

  it("signing in: the server's reason, or the page's own line for one it does not know", async () => {
    auth.login.mockRejectedValueOnce(refusal({ detail: "Request was throttled. Expected available in 42 seconds." }));
    draw(<Login />);
    expect(await signIn()).toHaveTextContent("Trop de demandes. Réessaie dans 42 secondes.");
    auth.login.mockRejectedValueOnce(refusal({ detail: "Something new." }));
    await userEvent.click(screen.getByRole("button", { name: fr.auth.openNotebook }));
    expect(await screen.findByText(fr.auth.invalidCredentials)).toBeInTheDocument();
  });

  it("signing up: every reason", async () => {
    auth.register.mockRejectedValueOnce(
      refusal({
        username: ["A user with that username already exists."],
        email: ["user with this email already exists."],
      }),
    );
    draw(<Register />);
    expect(await signUp()).toHaveTextContent(
      "Ce nom d'utilisateur est déjà pris. Un compte existe déjà avec cette adresse e-mail.",
    );
  });

  it("the dictionary: a word that is too long", () => {
    draw(<LookupStatus status="rejected" term="x" message="word is too long." failedText="Autre" onRetry={() => {}} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Ce mot est trop long.");
  });

  it("a document that failed: no raw error of the server", async () => {
    documents.list = [
      { id: 3, title: "Scan flou", file_type: "pdf", page_count: 1, processed: true, processing_error: "EOF marker not found", chunk_count: 0 },
    ];
    draw(<Documents />);
    expect(await screen.findByText("Le document n'a pas pu être lu.")).toBeInTheDocument();
    expect(screen.queryByText(/EOF/)).toBeNull();
  });

  it("the assistant: the picture to send is named", () => {
    draw(<ImagePreviewBanner file={new File(["x"], "marche.png", { type: "image/png" })} onRemove={() => {}} />);
    expect(screen.getByRole("img", { name: "Aperçu" })).toBeInTheDocument();
  });

  it("a note's toolbar writes French sample words", async () => {
    draw(<MyNotesEdit />);
    for (const [button, text] of [["bold", "**gras**"], ["h2", "## Titre 2"], ["link", "[lien](url)"]]) {
      const body = screen.getByLabelText(fr.myNotes.edit.bodyLabel);
      await userEvent.clear(body);
      await userEvent.click(screen.getByRole("button", { name: fr.myNotes.toolbar[button] }));
      expect(body).toHaveValue(text);
    }
  });
});
