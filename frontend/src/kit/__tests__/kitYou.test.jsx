import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import i18n from "../../i18n";

// The kit build swaps the app's API client for the fake one; so do these tests.
vi.mock("../../api/client", async () => import("../fakeClient"));

import { setLearner } from "../fakeClient";
import KitBoard from "../KitBoard";
import FrameApp from "../FrameApp";
import { DEFAULT_STATE, PLACE_SCREENS } from "../kitState";
import { YOU_SCREENS } from "../places/you";
import { MISTAKES, MY_NOTES } from "../fixtures/you";

const FR = { ...DEFAULT_STATE, lang: "fr" };
const WAIT = { timeout: 4000 };

beforeEach(async () => {
  localStorage.clear();
  setLearner("fr");
  await i18n.changeLanguage("en");
});

describe("the You place in the UI kit", () => {
  it("the board shows every You page at both sizes under Places", () => {
    const { container } = render(<KitBoard />);
    const heading = screen.getByRole("heading", { level: 3, name: "Places" });
    const group = heading.closest('[role="group"]');
    expect(YOU_SCREENS.map((s) => s.route)).toEqual([
      "/report",
      "/progress?scene=firstWords",
      "/progress/mistakes",
      "/my-notes",
      "/my-notes/public/12",
      "/my-notes/12",
      "/login",
      "/no-such-page",
    ]);
    expect(PLACE_SCREENS).toEqual(expect.arrayContaining(YOU_SCREENS));
    for (const s of YOU_SCREENS) {
      expect(s.learner, s.id).toBe("fr");
      const frames = group.querySelectorAll(`iframe[data-screen="${s.id}"]`);
      expect([...frames].map((f) => f.getAttribute("width")), s.id).toEqual(["390", "1280"]);
      for (const f of frames) {
        const src = new URL(f.getAttribute("src"), "http://kit.test/kit.html");
        expect(src.searchParams.get("frame")).toBe(s.route);
        expect(src.searchParams.get("learner")).toBe("fr");
      }
    }
    expect(container.querySelectorAll("iframe[data-screen^='you-']")).toHaveLength(YOU_SCREENS.length * 2);
  });

  it("every You frame is named after the place, in English and in French", async () => {
    const fr = (await import("../../locales/fr.json")).default;
    const en = (await import("../../locales/en.json")).default;
    for (const s of YOU_SCREENS) {
      expect(en.kit.screens[s.id], s.id).toMatch(/^You, /);
      expect(fr.kit.screens[s.id], s.id).toMatch(/^Toi, /);
    }
    expect(en.kit.screens["you-login"]).toBe("You, sign in");
    expect(fr.kit.screens["you-login"]).toBe("Toi, connexion");
    expect(en.kit.screens["you-not-found"]).toBe("You, a missing page");
    expect(fr.kit.screens["you-not-found"]).toBe("Toi, une page introuvable");
  });

  it.each(YOU_SCREENS.map((s) => [s.id, s.route]))("the %s frame renders its page", async (_id, route) => {
    const { container } = render(<FrameApp route={route} initial={DEFAULT_STATE} />);
    expect(await screen.findByRole("main", {}, WAIT)).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/something went wrong/i);
  });

  it("the report frame shows the TCF report", async () => {
    render(<FrameApp route="/report" initial={FR} />);
    expect(await screen.findByRole("heading", { level: 1, name: "Ton rapport TCF" }, WAIT)).toBeInTheDocument();
    expect(await screen.findAllByRole("heading", { level: 3 }, WAIT)).toHaveLength(4);
  });

  it("the mistake journal frame lists the made-up mistakes, a chat correction among them", async () => {
    render(<FrameApp route="/progress/mistakes" initial={FR} />);
    const list = await screen.findByRole("list", { name: "Erreurs" }, WAIT);
    expect(within(list).getByText(MISTAKES[1].user_answer)).toBeInTheDocument();
    expect(within(list).getAllByRole("listitem")).toHaveLength(MISTAKES.length);
    // The chat correction: no question line, filed under "Other".
    const chat = MISTAKES.find((m) => !m.question_prompt);
    expect(chat.mistake_type).toBe("other");
    expect(within(list).getByText("Autre")).toBeInTheDocument();
  });

  it("the progress frame shows how well the words are known", async () => {
    render(<FrameApp route="/progress" initial={FR} />);
    const panel = await screen.findByRole("region", { name: "À quel point connais-tu tes mots\u202f?" }, WAIT);
    expect(within(panel).getByText("240 mots jusqu'ici")).toBeInTheDocument();
    expect(within(panel).getByText("le théâtre")).toBeInTheDocument();
  });

  it("the my notes frame lists the notes", async () => {
    render(<FrameApp route="/my-notes" initial={FR} />);
    expect(await screen.findByText(MY_NOTES[0].title, {}, WAIT)).toBeInTheDocument();
  });

  it("the login frame shows the form", async () => {
    render(<FrameApp route="/login" initial={DEFAULT_STATE} />);
    expect(await screen.findByRole("heading", { level: 2, name: "Sign in" }, WAIT)).toBeInTheDocument();
  });
});
