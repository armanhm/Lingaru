import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import { listMyNotes } from "../../api/myNotes";
import { shellRoute } from "../../test/routeTable";
import MyNotes from "../MyNotes";

const h = vi.hoisted(() => ({ user: { target_language: "fr" } }));

vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("../../api/myNotes", () => ({ listMyNotes: vi.fn() }));

const LONG_TITLE = "Lesaccordsduparticipepasséaveclauxiliaireavoirquandlecomplémentestplacéavant";

const NOTES = [
  {
    id: 3,
    title: "Le subjonctif après bien que",
    kind: "grammar",
    is_favorite: true,
    is_public: true,
    tags: ["subjonctif", "b2"],
    body_preview: "Après **bien que**, le subjonctif.",
    updated_at: new Date(Date.now() - 5 * 60 * 1000).toISOString(),
  },
  {
    id: 4,
    title: "",
    kind: "dialog",
    is_favorite: false,
    is_public: false,
    tags: ["café", "b2", "oral", "rue", "marché"],
    body_preview: "",
    updated_at: null,
  },
  {
    id: 5,
    title: LONG_TITLE,
    kind: "vocabulary",
    is_favorite: false,
    is_public: false,
    tags: [],
    body_preview: "La boulangerie de Zélie.",
    updated_at: null,
  },
];

const ok = (data) => Promise.resolve({ data });

function renderPage() {
  return render(
    <MemoryRouter>
      <MyNotes />
    </MemoryRouter>,
  );
}

beforeEach(async () => {
  h.user = { target_language: "fr" };
  listMyNotes.mockReset();
  listMyNotes.mockImplementation(() => ok(NOTES));
  await i18n.changeLanguage("en");
});

afterEach(() => {
  vi.useRealTimers();
});

describe("MyNotes", () => {
  it("declares the sky at its route", () =>
    expect(shellRoute("my-notes")).toEqual({ element: "<Surface sky><MyNotes /></Surface>", inGroup: false }));

  it("asks for the learner's language first", async () => {
    const { unmount } = renderPage();
    await waitFor(() => expect(listMyNotes).toHaveBeenCalledWith({ language: "fr" }));
    expect(screen.getByRole("button", { name: "FR" })).toHaveAttribute("aria-pressed", "true");
    unmount();

    listMyNotes.mockClear();
    h.user = { target_language: "en" };
    renderPage();
    await waitFor(() => expect(listMyNotes).toHaveBeenCalledWith({ language: "en" }));
    expect(screen.getByRole("button", { name: "EN" })).toHaveAttribute("aria-pressed", "true");
  });

  it("shows each note as a link to its editor", async () => {
    renderPage();
    const link = await screen.findByRole("link", { name: "Le subjonctif après bien que" });
    expect(link).toHaveAttribute("href", "/my-notes/3");
    expect(within(link).getByText("Shared")).toBeInTheDocument();
    expect(within(link).getByText("Favorite")).toBeInTheDocument();
    expect(within(link).getByText("Grammar")).toBeInTheDocument();
    expect(within(link).getByText("#subjonctif")).toBeInTheDocument();
    expect(within(link).getByText("5 minutes ago")).toBeInTheDocument();
    // The preview is markdown.
    expect(within(link).getByText("bien que").tagName).toBe("STRONG");

    // No title: the untitled line; four tags shown, then the count of the rest.
    const untitled = screen.getByRole("link", { name: en.myNotes.untitled });
    expect(untitled).toHaveAttribute("href", "/my-notes/4");
    expect(within(untitled).queryByText("Shared")).not.toBeInTheDocument();
    expect(within(untitled).queryByText("Favorite")).not.toBeInTheDocument();
    expect(within(untitled).getByText("#rue")).toBeInTheDocument();
    expect(within(untitled).queryByText("#marché")).not.toBeInTheDocument();
    expect(within(untitled).getByText("+1")).toBeInTheDocument();
    expect(within(untitled).getByText(en.myNotes.emptySubtitle)).toBeInTheDocument();

    const list = screen.getByRole("list", { name: en.myNotes.listLabel });
    expect(within(list).getAllByRole("link")).toHaveLength(3);
  });

  it("filters by kind, favourites, language and tag", async () => {
    renderPage();
    await screen.findByRole("link", { name: "Le subjonctif après bien que" });
    const kinds = screen.getByRole("group", { name: en.myNotes.kindLabel });

    fireEvent.click(within(kinds).getByRole("button", { name: "Grammar" }));
    await waitFor(() => expect(listMyNotes).toHaveBeenLastCalledWith({ language: "fr", kind: "grammar" }));
    expect(within(kinds).getByRole("button", { name: "Grammar" })).toHaveAttribute("aria-pressed", "true");

    // The chosen kind chosen again clears it.
    fireEvent.click(within(kinds).getByRole("button", { name: "Grammar" }));
    await waitFor(() => expect(listMyNotes).toHaveBeenLastCalledWith({ language: "fr" }));
    expect(within(kinds).getByRole("button", { name: en.myNotes.kindAll })).toHaveAttribute("aria-pressed", "true");

    const favorites = within(screen.getByRole("group", { name: en.myNotes.favoritesLabel })).getByRole("button", {
      name: en.myNotes.favoritesOnly,
    });
    fireEvent.click(favorites);
    await waitFor(() => expect(listMyNotes).toHaveBeenLastCalledWith({ language: "fr", favorite: 1 }));
    expect(favorites).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(favorites);
    await waitFor(() => expect(listMyNotes).toHaveBeenLastCalledWith({ language: "fr" }));

    const languages = screen.getByRole("group", { name: en.myNotes.languageLabel });
    fireEvent.click(within(languages).getByRole("button", { name: "EN" }));
    await waitFor(() => expect(listMyNotes).toHaveBeenLastCalledWith({ language: "en" }));
    fireEvent.click(within(languages).getByRole("button", { name: en.myNotes.languageAll }));
    await waitFor(() => expect(listMyNotes).toHaveBeenLastCalledWith({ language: "all" }));

    const tags = await screen.findByRole("group", { name: en.myNotes.tagsLabel });
    fireEvent.click(within(tags).getByRole("button", { name: "#subjonctif" }));
    await waitFor(() => expect(listMyNotes).toHaveBeenLastCalledWith({ language: "all", tag: "subjonctif" }));
    expect(within(tags).getByRole("button", { name: "#subjonctif" })).toHaveAttribute("aria-pressed", "true");
  });

  it("shows the tags row only when the notes have tags", async () => {
    listMyNotes.mockImplementation(() => ok([{ ...NOTES[2] }]));
    renderPage();
    await screen.findByRole("link", { name: LONG_TITLE });
    expect(screen.queryByRole("group", { name: en.myNotes.tagsLabel })).not.toBeInTheDocument();
  });

  it("searches after a pause", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    renderPage();
    await act(async () => {});
    expect(listMyNotes).toHaveBeenLastCalledWith({ language: "fr" });

    const search = screen.getByRole("searchbox", { name: en.myNotes.searchPlaceholder });
    expect(search).toHaveAttribute("placeholder", en.myNotes.searchPlaceholder);
    fireEvent.change(search, { target: { value: "verbe " } });
    await act(async () => {
      vi.advanceTimersByTime(299);
    });
    expect(listMyNotes).toHaveBeenLastCalledWith({ language: "fr" });
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(listMyNotes).toHaveBeenLastCalledWith({ language: "fr", q: "verbe" });
  });

  it("empty: the line and New session; with a filter, the filtered line", async () => {
    listMyNotes.mockImplementation(() => ok([]));
    const { container } = renderPage();
    expect(await screen.findByText(en.myNotes.emptyTitle)).toBeInTheDocument();
    const empty = container.querySelector('[data-page-state="empty"]');
    const action = within(empty).getByRole("link", { name: en.myNotes.newSession });
    expect(action).toHaveAttribute("href", "/my-notes/new");
    // A drawn plus, not a typed one.
    expect(action).toHaveTextContent(/^New session$/);
    expect(action.querySelector("svg")).toHaveAttribute("aria-hidden", "true");

    fireEvent.click(screen.getByRole("button", { name: en.myNotes.favoritesOnly }));
    expect(await screen.findByText(en.myNotes.emptyFiltered)).toBeInTheDocument();
    expect(screen.queryByText(en.myNotes.emptyTitle)).not.toBeInTheDocument();
    const filtered = container.querySelector('[data-page-state="empty"]');
    expect(within(filtered).queryByRole("link")).not.toBeInTheDocument();
    // New session stays in the tools row.
    expect(screen.getByRole("link", { name: en.myNotes.newSession })).toHaveAttribute("href", "/my-notes/new");
  });

  it("a failed load: the alert and Retry, which asks again", async () => {
    listMyNotes.mockImplementationOnce(() => Promise.reject(new Error("net")));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent(en.myNotes.listError);
    fireEvent.click(screen.getByRole("button", { name: en.common.retry }));
    expect(await screen.findByRole("link", { name: "Le subjonctif après bien que" })).toBeInTheDocument();
    expect(listMyNotes).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    const title = screen.getByRole("heading", { level: 1, name: en.myNotes.pageTitle });
    await waitFor(() => expect(title).toHaveFocus());
  });

  it("while loading: the header and one status line", async () => {
    listMyNotes.mockImplementation(() => new Promise(() => {}));
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: en.myNotes.pageTitle })).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(en.myNotes.loading);
  });

  it("cards of a row share its height; a long title wraps", async () => {
    renderPage();
    const list = await screen.findByRole("list", { name: en.myNotes.listLabel });
    expect(list.className).not.toMatch(/auto-rows-fr/);
    expect(list.className).toMatch(/sm:grid-cols-2/);
    for (const link of within(list).getAllByRole("link")) {
      expect(link.className).toMatch(/(^|\s)h-full(\s|$)/);
      expect(link.className).toMatch(/(^|\s)glass(\s|$)/);
    }
    const title = screen.getByRole("heading", { level: 2, name: LONG_TITLE });
    expect(title.className).toContain("[overflow-wrap:anywhere]");
    expect(title.className).toMatch(/line-clamp-2/);
  });

  it("speaks French", async () => {
    await i18n.changeLanguage("fr");
    renderPage();
    expect(await screen.findByRole("link", { name: "Le subjonctif après bien que" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Mes notes" })).toBeInTheDocument();
    expect(screen.getByText("il y a 5 minutes")).toBeInTheDocument();
  });
});
