import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import i18n from "../../i18n";

// The kit build swaps the app's API client for the fake one (vite.kit.config.mjs);
// the tests do the same, so every screen here runs on the fixtures.
vi.mock("../../api/client", async () => import("../fakeClient"));

import client, { setLearner } from "../fakeClient";
import KitBoard from "../KitBoard";
import FrameApp from "../FrameApp";
import { DEFAULT_STATE, PATTERN_SCREENS, SCREENS, STATE_MESSAGE } from "../kitState";
import { TODAY_FR } from "../fixtures/core";

const frontend = join(import.meta.dirname, "../../..");

beforeEach(async () => {
  localStorage.clear();
  setLearner("fr");
  await i18n.changeLanguage("en");
});

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.className = "";
});

describe("the UI kit", () => {
  it("the board renders tokens, components and screens", () => {
    const { container } = render(<KitBoard />);
    expect(container.querySelector("[data-ui-kit]")).not.toBeNull();
    for (const name of ["Tokens", "Components", "Screens"]) {
      expect(screen.getByRole("heading", { level: 2, name })).toBeInTheDocument();
    }
    expect(SCREENS.map((s) => s.route)).toEqual([
      "/today",
      "/today",
      "/practice",
      "/read",
      "/ask",
      "/you",
      "/settings",
      "/progress",
    ]);
    expect(SCREENS.filter((s) => s.route === "/today").map((s) => s.learner)).toEqual(["fr", "en"]);
    for (const s of SCREENS) {
      const frames = container.querySelectorAll(`iframe[data-screen="${s.id}"]`);
      expect([...frames].map((f) => f.getAttribute("width")), s.id).toEqual(["390", "1280"]);
      for (const f of frames) {
        const src = new URL(f.getAttribute("src"), "http://kit.test/kit.html");
        expect(src.searchParams.get("frame")).toBe(s.route);
        expect(src.searchParams.get("learner")).toBe(s.learner);
      }
    }
  });

  it("the board has a frame for each of the five pilots", () => {
    const { container } = render(<KitBoard />);
    expect(screen.getByRole("heading", { level: 3, name: "Page patterns" })).toBeInTheDocument();
    expect(PATTERN_SCREENS.map((s) => s.route)).toEqual([
      "/practice/srs",
      "/news/7",
      "/grammar",
      "/assistant",
      "/settings/profile",
    ]);
    for (const s of PATTERN_SCREENS) {
      const frames = container.querySelectorAll(`iframe[data-screen="${s.id}"]`);
      expect([...frames].map((f) => f.getAttribute("width")), s.id).toEqual(["390", "1280"]);
      const src = new URL(frames[0].getAttribute("src"), "http://kit.test/kit.html");
      expect(src.searchParams.get("frame")).toBe(s.route);
    }
  });

  it.each(PATTERN_SCREENS.map((s) => [s.id, s.route]))("the %s frame renders its page", async (_id, route) => {
    const { container } = render(<FrameApp route={route} initial={DEFAULT_STATE} />);
    expect(await screen.findByRole("main", {}, { timeout: 4000 })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/something went wrong/i);
  });

  it("screens render with the fake client and no network", async () => {
    const xhr = vi.spyOn(XMLHttpRequest.prototype, "open");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    render(<FrameApp route="/today" initial={DEFAULT_STATE} />);
    expect(await screen.findByText(TODAY_FR.article.title, {}, { timeout: 4000 })).toBeInTheDocument();
    // Mid-session: some questions already carry their correction.
    expect(screen.getByRole("heading", { name: "Practice" })).toBeInTheDocument();
    expect(xhr).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("the control bar changes the sky and language", async () => {
    const user = userEvent.setup();
    const { container } = render(<KitBoard />);
    const frame = container.querySelector("iframe");
    const post = vi.spyOn(frame.contentWindow, "postMessage");

    await user.click(within(screen.getByRole("group", { name: "Time of day" })).getByRole("radio", { name: "Night" }));
    await user.click(within(screen.getByRole("group", { name: "Weather" })).getByRole("radio", { name: "Snow" }));
    const html = document.documentElement;
    expect(html).toHaveAttribute("data-sky-phase", "night");
    expect(html).toHaveAttribute("data-sky-weather", "snow");
    expect(html).toHaveClass("dark");
    expect(post).toHaveBeenLastCalledWith(
      { type: STATE_MESSAGE, state: expect.objectContaining({ phase: "night", weather: "snow" }) },
      "*",
    );

    await user.click(within(screen.getByRole("group", { name: "Theme" })).getByRole("radio", { name: "Always day" }));
    expect(html).toHaveAttribute("data-sky-phase", "day");
    expect(html).not.toHaveClass("dark");

    await user.click(within(screen.getByRole("group", { name: "Language" })).getByRole("radio", { name: "Français" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Écrans" })).toBeInTheDocument();
    expect(post).toHaveBeenLastCalledWith(
      { type: STATE_MESSAGE, state: expect.objectContaining({ lang: "fr", theme: "day" }) },
      "*",
    );
  });

  it("unknown URLs resolve empty", async () => {
    const log = vi.spyOn(console, "log");
    const warn = vi.spyOn(console, "warn");
    const error = vi.spyOn(console, "error");
    await expect(client.get("/kit/nothing-here/")).resolves.toEqual({ data: {} });
    await expect(client.post("/kit/nothing-here/", { a: 1 })).resolves.toEqual({ data: {} });
    await expect(client.delete("/kit/nothing-here/")).resolves.toEqual({ data: {} });
    expect(log).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    // The interceptors exist and do nothing.
    expect(() => client.interceptors.request.use(() => {})).not.toThrow();
    expect(() => client.interceptors.response.use(() => {}, () => {})).not.toThrow();
    // A known URL answers from the fixtures, for the learner the frame chose.
    expect((await client.get("/users/me/")).data).toMatchObject({ username: "camille", target_language: "fr", city: "Toronto" });
    setLearner("en");
    expect((await client.get("/users/me/")).data).toMatchObject({ target_language: "en" });
  });

  it("the production build has no kit", () => {
    const script = join(frontend, "scripts/checks/no-gallery-in-build.mjs");
    const dir = mkdtempSync(join(tmpdir(), "kit-check-"));
    try {
      writeFileSync(join(dir, "index-abc.js"), "console.log('app');");
      expect(spawnSync(process.execPath, [script, dir]).status).toBe(0);
      writeFileSync(join(dir, "kit-def.js"), 'el.setAttribute("data-ui-kit", "")');
      const leaked = spawnSync(process.execPath, [script, dir], { encoding: "utf8" });
      expect(leaked.status).toBe(1);
      expect(leaked.stderr).toContain("data-ui-kit");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    // The app never imports the kit or the old gallery.
    const app = readFileSync(join(frontend, "src/App.jsx"), "utf8");
    expect(app).not.toMatch(/kit\/|pages\/dev|dev\/ui/);
  });
});
