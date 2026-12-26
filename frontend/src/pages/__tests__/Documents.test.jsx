import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";
import { shellRoute } from "../../test/routeTable";

const api = vi.hoisted(() => ({ getDocuments: vi.fn(), uploadDocument: vi.fn(), deleteDocument: vi.fn() }));
const toast = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock("../../api/documents", () => api);
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => toast }));

import Documents from "../Documents";

// Made-up documents: one indexed, one still processing, one that failed.
const GRAMMAR = { id: 1, title: "Grammaire de Camille", file_type: "pdf", page_count: 12, processed: true, processing_error: "", chunk_count: 40 };
const NOTES = { id: 2, title: "Notes de Léa", file_type: "txt", page_count: 1, processed: false, processing_error: "", chunk_count: 0 };
const BROKEN = { id: 3, title: "Scan flou", file_type: "pdf", page_count: null, processed: true, processing_error: "No text found in the file.", chunk_count: 0 };

const list = (docs) => ({ data: { results: structuredClone(docs) } });

beforeEach(() => {
  vi.clearAllMocks();
  api.getDocuments.mockResolvedValue(list([GRAMMAR, NOTES, BROKEN]));
  api.deleteDocument.mockResolvedValue({});
  vi.spyOn(window, "confirm").mockReturnValue(true);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await i18n.changeLanguage("en");
});

const renderPage = async () => {
  const view = render(<Documents />);
  await screen.findByRole("list", { name: "Your documents" }).catch(() => {});
  return view;
};
const card = (title) => screen.getByRole("heading", { level: 2, name: title }).closest("li");
const chooseFile = (user, name = "cours.pdf") =>
  user.upload(screen.getByLabelText("File"), new File(["bonjour"], name, { type: "application/pdf" }));

describe("Documents", () => {
  it("sits on the sky as a Library page", async () => {
    expect(shellRoute("documents")).toEqual({ element: "<Surface sky><Documents /></Surface>", inGroup: false });
    const { container } = await renderPage();
    expect(container.firstChild).toHaveClass("max-w-6xl");
    const header = screen.getByRole("heading", { level: 1, name: "Documents" }).closest("header");
    expect(within(header).getByText("Read")).toBeInTheDocument();
    expect(within(header).getByText(/Upload your French textbooks and notes/)).toBeInTheDocument();
    const form = screen.getByRole("region", { name: "Upload a document" });
    expect(form).toHaveAttribute("data-settings-group");
    expect(within(form).getByRole("heading", { level: 2, name: "Upload a document" })).toBeInTheDocument();
    expect(within(form).getByLabelText("Title")).toBeInTheDocument();
    expect(within(form).getByLabelText("File")).toHaveAccessibleDescription("PDF or TXT, best under 10 MB.");
  });

  it("lists the documents with their status, pages and chunks", async () => {
    await renderPage();
    const listEl = screen.getByRole("list", { name: "Your documents" });
    expect(listEl).toHaveAttribute("role", "list");
    expect(listEl).toHaveClass("grid", "items-stretch");
    expect(within(listEl).getAllByRole("listitem")).toHaveLength(3);

    const grammar = card("Grammaire de Camille");
    expect(grammar).toHaveTextContent("PDF · 12 pages");
    expect(grammar).toHaveTextContent("Indexed");
    expect(grammar).toHaveTextContent("40 chunks");
    const glass = grammar.firstElementChild;
    expect(glass).toHaveClass("glass", "h-full");
    expect(within(grammar).getByText("40 chunks").parentElement).toHaveClass("mt-auto");

    const notes = card("Notes de Léa");
    expect(notes).toHaveTextContent("TXT · 1 page");
    expect(notes).toHaveTextContent("Processing…");
    expect(notes).toHaveTextContent("0 chunks");

    const broken = card("Scan flou");
    expect(broken).toHaveTextContent("Error");
    expect(within(broken).getByText("No text found in the file.")).toHaveClass("text-err");
    expect(broken).toHaveTextContent("Pages unknown");
  });

  it("asks for a title before uploading, then uploads and lists the new document first", async () => {
    const user = userEvent.setup();
    const added = { id: 9, title: "Cours du lundi", file_type: "pdf", page_count: 2, processed: false, processing_error: "", chunk_count: 0 };
    api.uploadDocument.mockResolvedValue({ data: added });
    await renderPage();
    await chooseFile(user);
    await user.click(screen.getByRole("button", { name: "Upload" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Enter a title for the document.");
    expect(api.uploadDocument).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText("Title"), "  Cours du lundi ");
    await user.click(screen.getByRole("button", { name: "Upload" }));
    await waitFor(() => expect(api.uploadDocument).toHaveBeenCalledTimes(1));
    const [file, title] = api.uploadDocument.mock.calls[0];
    expect(file.name).toBe("cours.pdf");
    expect(title).toBe("Cours du lundi");
    await waitFor(() => expect(toast.showToast).toHaveBeenCalledWith("Document uploaded.", "success"));
    const items = within(screen.getByRole("list", { name: "Your documents" })).getAllByRole("listitem");
    expect(within(items[0]).getByRole("heading", { level: 2 })).toHaveTextContent("Cours du lundi");
    expect(items).toHaveLength(4);
    expect(screen.getByLabelText("Title")).toHaveValue("");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows the server's file error under the form", async () => {
    const user = userEvent.setup();
    api.uploadDocument.mockRejectedValue({ response: { data: { file: ["Only PDF and TXT files are supported."] } } });
    await renderPage();
    await user.type(screen.getByLabelText("Title"), "Image");
    await chooseFile(user, "photo.pdf");
    await user.click(screen.getByRole("button", { name: "Upload" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Only PDF and TXT files are supported.");
    expect(alert).toHaveClass("text-err");
    expect(screen.getByRole("region", { name: "Upload a document" })).toContainElement(alert);
    expect(screen.getByRole("button", { name: "Upload" })).toBeEnabled();
  });

  it("deletes after the confirm and toasts", async () => {
    const user = userEvent.setup();
    await renderPage();
    await user.click(within(card("Notes de Léa")).getByRole("button", { name: "Delete" }));
    expect(window.confirm).toHaveBeenCalledWith('Delete "Notes de Léa"? This cannot be undone.');
    expect(api.deleteDocument).toHaveBeenCalledWith(2);
    await waitFor(() => expect(screen.queryByRole("heading", { name: "Notes de Léa" })).toBeNull());
    expect(toast.showToast).toHaveBeenCalledWith("Document deleted.", "success");
  });

  it("does not delete when the confirm is cancelled", async () => {
    const user = userEvent.setup();
    window.confirm.mockReturnValue(false);
    await renderPage();
    await user.click(within(card("Notes de Léa")).getByRole("button", { name: "Delete" }));
    expect(api.deleteDocument).not.toHaveBeenCalled();
    expect(card("Notes de Léa")).toBeInTheDocument();
    expect(toast.showToast).not.toHaveBeenCalled();
  });

  it("toasts when a delete fails and keeps the document", async () => {
    const user = userEvent.setup();
    api.deleteDocument.mockRejectedValue(new Error("x"));
    await renderPage();
    await user.click(within(card("Notes de Léa")).getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(toast.showToast).toHaveBeenCalledWith("Could not delete the document.", "error"));
    expect(card("Notes de Léa")).toBeInTheDocument();
  });

  it("shows one sentence when there are none, and an error with Retry that loads again", async () => {
    api.getDocuments.mockResolvedValueOnce(list([]));
    const { unmount } = render(<Documents />);
    expect(screen.getByRole("status")).toHaveAttribute("data-page-state", "loading");
    const empty = await screen.findByText(/No documents yet/);
    expect(empty.closest("[data-page-state]")).toHaveAttribute("data-page-state", "empty");
    expect(screen.queryByRole("list")).toBeNull();
    unmount();

    const user = userEvent.setup();
    api.getDocuments.mockRejectedValueOnce(new Error("down"));
    render(<Documents />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("We could not load your documents.");
    expect(alert.closest("[data-page-state]")).toHaveAttribute("data-page-state", "error");
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("list", { name: "Your documents" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Documents" })).toHaveFocus();
    expect(api.getDocuments).toHaveBeenCalledTimes(3);
  });

  it("has French strings with the same keys, using tu, and no em-dash", async () => {
    // Every string of the namespace, nested ones included, by its dotted key.
    const flat = (o, at = "") =>
      Object.entries(o).flatMap(([k, v]) => (typeof v === "string" ? [[at + k, v]] : flat(v, `${at}${k}.`)));
    const en_ = Object.fromEntries(flat(en.documents));
    const fr_ = Object.fromEntries(flat(fr.documents));
    expect(Object.keys(fr_).sort()).toEqual(Object.keys(en_).sort());
    const dash = String.fromCodePoint(0x2014);
    for (const [key, value] of [...Object.entries(en_), ...Object.entries(fr_)]) {
      expect(value, key).toBeTruthy();
      expect(value, key).not.toContain(dash);
    }
    for (const value of Object.values(fr_)) expect(value).not.toMatch(/\b(vous|votre|vos)\b/i);
    expect(fr.documents.needTitle).toBe("Donne un titre au document.");
    await i18n.changeLanguage("fr");
    await renderPage();
    expect(screen.getByRole("heading", { level: 1, name: "Documents" })).toBeInTheDocument();
    expect(screen.getByText("Lire")).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Tes documents" })).toBeInTheDocument();
    expect(card("Grammaire de Camille")).toHaveTextContent("Indexé");
  });
});
