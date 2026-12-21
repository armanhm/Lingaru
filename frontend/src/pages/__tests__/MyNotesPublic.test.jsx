import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import { getPublicMyNote } from "../../api/myNotes";
import { shellRoute } from "../../test/routeTable";
import MyNotesPublic from "../MyNotesPublic";

const h = vi.hoisted(() => ({ user: { username: "zelie" } }));

vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("../../api/myNotes", () => ({ getPublicMyNote: vi.fn() }));

const NOTE = {
  id: 7,
  title: "Les accords du participe passé",
  kind: "grammar",
  is_public: true,
  owner_username: "camille",
  tags: ["participe", "b1"],
  body_markdown: "## Avec avoir\n\nLe participe s'accorde avec le complément placé **avant**.",
};

function renderAt(entries = ["/my-notes/public/7"], initialIndex) {
  return render(
    <MemoryRouter initialEntries={entries} initialIndex={initialIndex}>
      <Routes>
        <Route path="/my-notes/public/:id" element={<MyNotesPublic />} />
        <Route path="/my-notes" element={<p>My notes stand-in</p>} />
        <Route path="/news" element={<p>News stand-in</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

const notFound = () => Promise.reject(Object.assign(new Error("404"), { response: { status: 404 } }));

beforeEach(async () => {
  h.user = { username: "zelie" };
  getPublicMyNote.mockReset();
  getPublicMyNote.mockResolvedValue({ data: NOTE });
  await i18n.changeLanguage("en");
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("MyNotesPublic", () => {
  it("declares the sky at its route", () =>
    expect(shellRoute("my-notes/public/:id")).toEqual({
      element: "<Surface sky><MyNotesPublic /></Surface>",
      inGroup: false,
    }));

  it("reads the note on the reading sheet", async () => {
    renderAt();
    const title = await screen.findByRole("heading", { level: 1, name: NOTE.title });
    const sheet = title.closest("[data-reading-sheet]");
    expect(sheet).not.toBeNull();
    expect(getPublicMyNote).toHaveBeenCalledWith("7");
    const meta = sheet.querySelector("[data-reading-meta]");
    expect(within(meta).getByText("Grammar")).toBeInTheDocument();
    expect(within(meta).getByText(en.myNotes.sharedBadge)).toBeInTheDocument();
    expect(within(meta).getByText("Shared by camille")).toBeInTheDocument();
    const tags = within(sheet).getByRole("list", { name: en.myNotes.public.tagsLabel });
    expect(within(tags).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["#participe", "#b1"]);
    expect(await within(sheet).findByRole("heading", { level: 3, name: "Avec avoir" })).toBeInTheDocument();
    expect(within(sheet).getByText("avant").tagName).toBe("STRONG");
    // The note's own headings sit under its title: one h1 on the page.
    expect(screen.getAllByRole("heading", { level: 1 })).toEqual([title]);
    // A signed-in learner is not asked to sign up.
    expect(screen.queryByRole("link", { name: en.myNotes.public.signUp })).not.toBeInTheDocument();
  });

  it("asks a visitor to sign up", async () => {
    h.user = null;
    renderAt();
    await screen.findByRole("heading", { level: 1, name: NOTE.title });
    expect(screen.getByRole("link", { name: en.myNotes.public.signUp })).toHaveAttribute("href", "/register");
  });

  it("a '# heading' in the note is an h2 under the title, not a second h1", async () => {
    getPublicMyNote.mockResolvedValue({ data: { ...NOTE, body_markdown: "# Un\n\nLe texte." } });
    renderAt();
    const title = await screen.findByRole("heading", { level: 1, name: NOTE.title });
    expect(screen.getAllByRole("heading", { level: 1 })).toEqual([title]);
    expect(screen.getByRole("heading", { level: 2, name: "Un" })).toBeInTheDocument();
  });

  it("no owner, no 'Shared by' line", async () => {
    getPublicMyNote.mockResolvedValue({ data: { ...NOTE, owner_username: "" } });
    renderAt();
    await screen.findByRole("heading", { level: 1, name: NOTE.title });
    expect(screen.queryByText(/Shared by/)).not.toBeInTheDocument();
  });

  it("Back goes to My notes when the note is the app's first page, whatever the tab's history", async () => {
    // The tab may hold other sites' pages; they are not a way back in the app.
    vi.spyOn(window.history, "length", "get").mockReturnValue(5);
    renderAt();
    await screen.findByRole("heading", { level: 1, name: NOTE.title });
    const back = screen.getByRole("link", { name: en.common.back });
    expect(back).toHaveAttribute("href", "/my-notes");
    fireEvent.click(back);
    expect(await screen.findByText("My notes stand-in")).toBeInTheDocument();
  });

  it("Back goes back a step when the app has a page before it", async () => {
    vi.spyOn(window.history, "length", "get").mockReturnValue(1);
    renderAt(["/news", "/my-notes/public/7"], 1);
    await screen.findByRole("heading", { level: 1, name: NOTE.title });
    fireEvent.click(screen.getByRole("link", { name: en.common.back }));
    expect(await screen.findByText("News stand-in")).toBeInTheDocument();
  });

  it("a note that is not shared: one line and a way back, no Retry", async () => {
    getPublicMyNote.mockImplementation(notFound);
    const { container } = renderAt();
    expect(await screen.findByText(en.myNotes.public.missing)).toBeInTheDocument();
    const state = container.querySelector('[data-page-state="empty"]');
    expect(state.closest("[data-reading-sheet]")).not.toBeNull();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: en.common.retry })).not.toBeInTheDocument();
    const way = within(state).getByRole("link", { name: en.myNotes.public.backToList });
    expect(way).toHaveAttribute("href", "/my-notes");
    fireEvent.click(way);
    expect(await screen.findByText("My notes stand-in")).toBeInTheDocument();
  });

  it("another failure: the alert and Retry, which asks again", async () => {
    getPublicMyNote.mockImplementationOnce(() => Promise.reject(new Error("net")));
    renderAt();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(en.myNotes.loadError);
    expect(alert.closest("[data-reading-sheet]")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: en.common.retry }));
    const title = await screen.findByRole("heading", { level: 1, name: NOTE.title }, { timeout: 3000 });
    expect(getPublicMyNote).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(title).toHaveFocus(), { timeout: 3000 });
  });

  it("while loading: one status line inside the sheet", () => {
    getPublicMyNote.mockImplementation(() => new Promise(() => {}));
    renderAt();
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent(en.myNotes.public.loading);
    expect(status.closest("[data-reading-sheet]")).not.toBeNull();
    expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
  });
});
