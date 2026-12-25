import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import { shellRoute } from "../../test/routeTable";

const api = vi.hoisted(() => ({ getTopics: vi.fn() }));
const auth = vi.hoisted(() => ({ user: { target_level: "B2" } }));

vi.mock("../../api/content", () => ({ getTopics: api.getTopics }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));

import Topics from "../Topics";

const topic = (id, level, extra = {}) => ({
  id,
  name_fr: `Sujet ${id}`,
  name_en: `Topic ${id}`,
  difficulty_level: level,
  lesson_count: 3,
  completed_lessons: 0,
  ...extra,
});

const TOPICS = [
  topic(1, 1),
  topic(2, 4, { completed_lessons: 2 }),
  topic(3, 4, { lesson_count: 1, completed_lessons: 1 }),
  topic(4, 4, { completed_lessons: undefined }),
  topic(5, 5),
  topic(6, 3),
];

function renderPage() {
  return render(
    <MemoryRouter>
      <Topics />
    </MemoryRouter>,
  );
}

const shelf = () => screen.findByRole("list", { name: /topics/i });

beforeEach(() => {
  vi.clearAllMocks();
  auth.user = { target_level: "B2" };
  api.getTopics.mockResolvedValue({ data: { results: TOPICS.map((t) => ({ ...t })) } });
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("Topics", () => {
  it("sits on the sky as a Library page", async () => {
    expect(shellRoute("topics")).toEqual({ element: "<Surface sky><Topics /></Surface>", inGroup: false });
    const { container } = renderPage();
    await shelf();
    expect(container.firstChild).toHaveClass("max-w-6xl");
  });

  it("shows the levels as the header's chips", async () => {
    renderPage();
    await shelf();
    const header = screen.getByRole("heading", { level: 1, name: "Topics" }).closest("header");
    expect(within(header).getByText("Read")).toBeInTheDocument();
    expect(within(header).getByText(/pick a notebook/i)).toBeInTheDocument();
    const group = within(header).getByRole("group", { name: "Level" });
    expect(within(group).getAllByRole("button").map((c) => c.textContent)).toEqual(["A1", "A2", "B1", "B2", "C1-C2"]);
    expect(within(group).getByRole("button", { name: "B2" })).toHaveAttribute("aria-pressed", "true");
  });

  it("shows the title, the description and five level chips", async () => {
    renderPage();
    await shelf();
    expect(screen.getByRole("heading", { level: 1, name: "Topics" })).toBeInTheDocument();
    expect(screen.getByText(/pick a notebook/i)).toBeInTheDocument();
    const chips = screen.getAllByRole("button", { name: /^(A1|A2|B1|B2|C1-C2)$/ }).map((c) => c.textContent);
    expect(chips).toEqual(["A1", "A2", "B1", "B2", "C1-C2"]);
  });

  it("selects the learner's target level first", async () => {
    renderPage();
    await shelf();
    expect(screen.getByRole("button", { name: "B2" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "A1" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });

  it("moves to the target level when the profile arrives later, and keeps a chip chosen before", async () => {
    auth.user = null;
    const { rerender } = renderPage();
    await shelf();
    await userEvent.click(screen.getByRole("button", { name: "A1" }));
    auth.user = { target_level: "C1" };
    rerender(<MemoryRouter><Topics /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "C1-C2" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "A1" }));
    rerender(<MemoryRouter><Topics /></MemoryRouter>);
    expect(screen.getByRole("button", { name: "A1" })).toHaveAttribute("aria-pressed", "true");
  });

  it.each(["C1", "C2"])("selects C1-C2 for target level %s", async (level) => {
    auth.user = { target_level: level };
    renderPage();
    const list = await shelf();
    expect(screen.getByRole("button", { name: "C1-C2" })).toHaveAttribute("aria-pressed", "true");
    expect(within(list).getAllByRole("link")).toHaveLength(1);
    expect(within(list).getByRole("link", { name: /Sujet 5/ })).toHaveAttribute("href", "/topics/5");
  });

  it("shows each topic as a cover with its names, lessons and progress", async () => {
    renderPage();
    const list = await shelf();
    const links = within(list).getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["/topics/2", "/topics/3", "/topics/4"]);
    expect(links[0]).toHaveAccessibleName("Sujet 2 Topic 2 2 of 3 lessons done");
    expect(within(links[0]).getByText("Sujet 2")).toHaveAttribute("lang", "fr");
    expect(within(links[0]).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "67");
    expect(links[1]).toHaveAccessibleName(/1 of 1 lesson done$/);
    expect(within(links[1]).getByRole("progressbar")).toHaveAttribute("aria-valuenow", "100");
  });

  it("shows no progress for a topic without completed_lessons", async () => {
    renderPage();
    const list = await shelf();
    const link = within(list).getByRole("link", { name: /Sujet 4/ });
    expect(link).toHaveAccessibleName(/3 lessons$/);
    expect(link).not.toHaveTextContent(/of 3/);
    expect(within(link).queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("changes the shelf with the chip", async () => {
    renderPage();
    await shelf();
    await userEvent.click(screen.getByRole("button", { name: "A1" }));
    expect(screen.getByRole("button", { name: "A1" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "B2" })).toHaveAttribute("aria-pressed", "false");
    const list = await shelf();
    expect(within(list).getAllByRole("link")).toHaveLength(1);
    expect(within(list).getByRole("link", { name: /Sujet 1/ })).toBeInTheDocument();
  });

  it("says so in one sentence when a level has no topics", async () => {
    renderPage();
    await shelf();
    await userEvent.click(screen.getByRole("button", { name: "A2" }));
    expect(screen.getByText(/no A2 topics yet/i).closest("[data-page-state]")).toHaveAttribute("data-page-state", "empty");
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("shows a message and Retry when the request fails, and Retry refetches", async () => {
    api.getTopics.mockRejectedValueOnce(new Error("boom"));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not load/i);
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(api.getTopics).toHaveBeenCalledTimes(2);
    expect(await shelf()).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });

  it("has no emoji", async () => {
    renderPage();
    await shelf();
    expect(document.body.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it("is in French with the interface in French", async () => {
    await i18n.changeLanguage("fr");
    renderPage();
    const list = await screen.findByRole("list", { name: /sujets/i });
    expect(screen.getByRole("heading", { level: 1, name: "Sujets" })).toBeInTheDocument();
    expect(within(list).getByRole("link", { name: "Sujet 2 Topic 2 2 sur 3 leçons terminées" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Niveau" })).toBeInTheDocument();
  });
});
