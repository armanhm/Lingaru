import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import i18n from "../../i18n";
import en from "../../locales/en.json";

// The kit's fake API client, as in kit.test.jsx: no network.
vi.mock("../../api/client", async () => import("../fakeClient"));

import { setLearner } from "../fakeClient";
import KitBoard from "../KitBoard";
import FrameApp from "../FrameApp";
import { DEFAULT_STATE, PATTERN_SCREENS, PLACE_SCREENS } from "../kitState";
import { ASK_SCREENS } from "../places/ask";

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
  it("the Places group has both frames of /agents, and the pilots stay five", () => {
    expect(ASK_SCREENS).toContainEqual({ id: "ask-agents", route: "/agents", learner: "fr" });
    expect(PLACE_SCREENS).toEqual(expect.arrayContaining(ASK_SCREENS));
    expect(PATTERN_SCREENS.map((s) => s.route)).not.toContain("/agents");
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
});
