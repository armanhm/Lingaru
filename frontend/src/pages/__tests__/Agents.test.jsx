import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";

const api = vi.hoisted(() => ({ getAgents: vi.fn() }));
vi.mock("../../api/agents", () => ({ getAgents: api.getAgents }));

import { shellRoute } from "../../test/routeTable";
import Agents from "../Agents";

// Made-up agents, with the fields the API sends.
const AGENTS = [
  {
    slug: "tuteur",
    name: "Tuteur de conjugaison",
    tagline: "Fait reviser les temps, un verbe a la fois.",
    output_shape: "structured",
    tint: "from-accent-400 to-accent-600",
    best_for: ["B1"],
  },
  {
    slug: "plume",
    name: "Plume",
    tagline: "Relit tes textes.",
    output_shape: "free",
    tint: "from-info-400 to-info-600",
    best_for: [],
  },
];

const renderPage = () =>
  render(
    <MemoryRouter>
      <Agents />
    </MemoryRouter>,
  );

beforeEach(() => {
  vi.clearAllMocks();
  api.getAgents.mockResolvedValue({ data: structuredClone(AGENTS) });
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("Agents", () => {
  it("sits on the sky", () => {
    expect(shellRoute("agents")).toEqual({ element: "<Surface sky><Agents /></Surface>", inGroup: false });
  });

  it("is a library: the eyebrow, the title and the count, on the sky", async () => {
    renderPage();
    const title = screen.getByRole("heading", { level: 1, name: en.agents.pageTitle });
    const header = title.closest("header");
    expect(within(header).getByText(en.agents.eyebrow)).toHaveClass("text-fg");
    expect(await within(header).findByText("2 agents")).toHaveClass("text-fg");
  });

  it("lists each agent as a tile that opens its run", async () => {
    renderPage();
    const list = await screen.findByRole("list", { name: en.agents.listLabel });
    const links = within(list).getAllByRole("link");
    expect(links).toHaveLength(2);
    expect(links[0]).toHaveAccessibleName("Tuteur de conjugaison Fait reviser les temps, un verbe a la fois.");
    expect(links[0]).toHaveAttribute("href", "/agents/tuteur");
    expect(links[1]).toHaveAttribute("href", "/agents/plume");
    // The old card's details are not drawn: the run page shows them.
    expect(list.textContent).not.toMatch(/B1|@tuteur/);
    expect(list.innerHTML).not.toMatch(/from-accent-400|bg-linear/);
  });

  it("tiles share one height", async () => {
    renderPage();
    const list = await screen.findByRole("list", { name: en.agents.listLabel });
    expect(list).toHaveClass("auto-rows-fr");
    for (const link of within(list).getAllByRole("link")) expect(link).toHaveClass("h-full");
  });

  it("an empty list says so", async () => {
    api.getAgents.mockResolvedValue({ data: [] });
    renderPage();
    expect(await screen.findByText(en.agents.empty)).toBeInTheDocument();
    expect(screen.getByText(en.agents.empty).closest("[data-page-state]")).toHaveAttribute("data-page-state", "empty");
    expect(screen.queryByRole("list", { name: en.agents.listLabel })).toBeNull();
  });

  it("says it is loading while the agents come", () => {
    api.getAgents.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByRole("status")).toHaveAttribute("data-page-state", "loading");
  });

  it("a failed load offers Retry, and Retry loads again", async () => {
    const user = userEvent.setup();
    api.getAgents.mockRejectedValueOnce(new Error("offline"));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent(en.agents.error);
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("list", { name: en.agents.listLabel })).toBeInTheDocument();
    expect(api.getAgents).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("heading", { level: 1 })).toHaveFocus();
  });

  it("points to the Assistant", async () => {
    renderPage();
    await screen.findByRole("list", { name: en.agents.listLabel });
    const tip = screen.getByText((_, el) => el?.tagName === "P" && el.textContent === en.agents.tip.replace(/<\/?\w+>/g, ""));
    expect(tip.closest(".glass")).not.toBeNull();
    expect(within(tip).getByRole("link", { name: "Assistant" })).toHaveAttribute("href", "/assistant");
    expect([...tip.querySelectorAll("code")].map((c) => c.textContent)).toEqual(["@", "@grammar", "@correct"]);
  });

  it("speaks French with tu", async () => {
    await i18n.changeLanguage("fr");
    renderPage();
    expect(screen.getByText("Des outils qui te concentrent")).toBeInTheDocument();
    expect(await screen.findByText("2 agents")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Assistant" })).toHaveAttribute("href", "/assistant");
    expect(document.body.textContent).toContain(
      "Tu peux aussi appeler un agent depuis l'Assistant : tape @ puis son nom, par exemple @grammar ou @correct.",
    );
  });
});
