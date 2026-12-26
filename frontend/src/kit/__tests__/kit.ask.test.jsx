import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import i18n from "../../i18n";
import en from "../../locales/en.json";

// The kit's fake API client, as in kit.test.jsx: no network.
vi.mock("../../api/client", async () => import("../fakeClient"));

import { setLearner } from "../fakeClient";
import KitBoard from "../KitBoard";
import FrameApp from "../FrameApp";
import { DEFAULT_STATE, PATTERN_SCREENS, PLACE_SCREENS } from "../kitState";
import { ASK_SCREENS } from "../places/ask";

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

beforeEach(async () => {
  localStorage.clear();
  setLearner("fr");
  await i18n.changeLanguage("en");
});

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.className = "";
});

describe("the UI kit: the Ask place", () => {
  it("the Places group has both frames of /agents and /agents/tuteur, and the pilots stay five", () => {
    expect(ASK_SCREENS).toContainEqual({ id: "ask-agents", route: "/agents", learner: "fr" });
    expect(ASK_SCREENS).toContainEqual({ id: "ask-agent-run", route: "/agents/tuteur", learner: "fr" });
    expect(PLACE_SCREENS).toEqual(expect.arrayContaining(ASK_SCREENS));
    expect(PATTERN_SCREENS).toHaveLength(5);
    expect(PATTERN_SCREENS.map((s) => s.route)).not.toContain("/agents");
    expect(PATTERN_SCREENS.map((s) => s.route)).not.toContain("/agents/tuteur");
    const { container } = render(<KitBoard />);
    expect(screen.getByRole("heading", { level: 3, name: en.kit.sections.places })).toBeInTheDocument();
    for (const s of ASK_SCREENS) {
      expect(en.kit.screens[s.id], s.id).toBeTruthy();
      const frames = container.querySelectorAll(`iframe[data-screen="${s.id}"]`);
      expect([...frames].map((f) => f.getAttribute("width")), s.id).toEqual(["390", "1280"]);
      const src = new URL(frames[0].getAttribute("src"), "http://kit.test/kit.html");
      expect(src.searchParams.get("frame")).toBe(s.route);
    }
  });

  it("the /agents frame renders the agents list in main", async () => {
    render(<FrameApp route="/agents" initial={DEFAULT_STATE} />);
    const main = await screen.findByRole("main", {}, { timeout: 4000 });
    const list = await within(main).findByRole("list", { name: en.agents.listLabel }, { timeout: 4000 });
    expect(within(list).getAllByRole("link").length).toBeGreaterThanOrEqual(4);
    expect(main.textContent).not.toMatch(/something went wrong/i);
  });

  it("the Grammar Coach frame shows the plan, and a round begins", async () => {
    render(<FrameApp route="/agents/grammar-coach" initial={DEFAULT_STATE} />);
    const main = await screen.findByRole("main", {}, { timeout: 4000 });
    expect(await within(main).findByRole("heading", { name: /^Today: / }, { timeout: 4000 })).toBeInTheDocument();
    fireEvent.click(within(main).getByRole("button", { name: en.coach.start }));
    fireEvent.click(await within(main).findByRole("button", { name: en.coach.practise }, { timeout: 4000 }));
    expect(await within(main).findByText("Question 1 of 5", {}, { timeout: 4000 })).toBeInTheDocument();
    expect(main.textContent).not.toMatch(/something went wrong/i);
  });

  it("the /agents/tuteur frame renders the agent's name and its runs", async () => {
    render(<FrameApp route="/agents/tuteur" initial={DEFAULT_STATE} />);
    const main = await screen.findByRole("main", {}, { timeout: 4000 });
    expect(
      await within(main).findByRole("heading", { level: 1, name: "Tuteur de conjugaison" }, { timeout: 4000 }),
    ).toBeInTheDocument();
    const runs = await within(main).findByRole("navigation", { name: en.agentRun.sessionsTitle }, { timeout: 4000 });
    await within(runs).findByRole("button", { name: /^Le passé composé au marché/ }, { timeout: 4000 });
    expect(within(runs).getByRole("button", { name: /^Être ou avoir \?/ })).toBeInTheDocument();
    expect(main.textContent).not.toMatch(/something went wrong/i);
  });
});
