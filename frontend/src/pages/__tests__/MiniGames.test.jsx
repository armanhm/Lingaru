import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";
import { shellRoute } from "../../test/routeTable";
import { keyPaths } from "../../test/localeKeys";

let authValue;
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authValue }));

const api = vi.hoisted(() => ({ getAgents: vi.fn(), getMiniGameResults: vi.fn() }));
vi.mock("../../api/agents", () => ({ getAgents: api.getAgents }));
vi.mock("../../api/gamification", () => ({ getMiniGameResults: api.getMiniGameResults }));

import MiniGames from "../MiniGames";

const IDS = ["wordScramble", "matchPairs", "genderSnap", "speedRound", "missingLetter", "listening"];
const HREFS = [
  "/mini-games/word-scramble",
  "/mini-games/match-pairs",
  "/mini-games/gender-snap",
  "/mini-games/speed-round",
  "/mini-games/missing-letter",
  "/mini-games/listening-challenge",
];

// Made-up names on the real slugs the hub's hosts use (lib/gameHosts.js);
// "pronunciation-buddy" is missing, so Listening has no host.
const AGENTS = [
  { slug: "idiom-hunter", name: "Chasseur Malin" },
  { slug: "vocab-explorer", name: "Lexi Voyage" },
  { slug: "grammar-coach", name: "Maître Accord" },
  { slug: "translation-lab", name: "Atelier Passerelle" },
  { slug: "writing-editor", name: "Plume Fine" },
];

const HOURS = 3600 * 1000;
const yesterday = () => new Date(Date.now() - 26 * HOURS).toISOString();

const renderPage = () =>
  render(
    <MemoryRouter>
      <MiniGames />
    </MemoryRouter>,
  );

const list = () => screen.getByRole("list", { name: i18n.t("miniGames.listLabel") });
const cards = () => within(list()).getAllByRole("link");
const card = (id) => cards()[IDS.indexOf(id)];

beforeEach(() => {
  authValue = { user: { target_language: "fr" } };
  api.getAgents.mockResolvedValue({ data: AGENTS });
  api.getMiniGameResults.mockResolvedValue({
    data: { results: { word_scramble: { score: 7, total: 10, played_at: yesterday() } } },
  });
});
afterEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage("en");
});

describe("MiniGames", () => {
  it("is a library on the sky", () => {
    expect(shellRoute("mini-games")).toEqual({
      element: "<Surface sky><MiniGames /></Surface>",
      inGroup: false,
    });
  });

  it("lists the six games as cards, one link each, in order", async () => {
    renderPage();
    await screen.findByText("Last time: 7 of 10, yesterday");
    expect(cards().map((a) => a.getAttribute("href"))).toEqual(HREFS);
    within(list())
      .getAllByRole("listitem")
      .forEach((item) => expect(within(item).getAllByRole("link")).toHaveLength(1));
  });

  it("names each card by its title, host, keywords and last result", async () => {
    renderPage();
    await screen.findByText("Last time: 7 of 10, yesterday");
    expect(card("wordScramble")).toHaveAccessibleName(
      "Word Scramble with Chasseur Malin Vocabulary, 8 words, Tap or type Last time: 7 of 10, yesterday",
    );
    expect(card("speedRound")).toHaveAccessibleName(
      "Speed Round with Atelier Passerelle Translation, 45 seconds, True or false Not played yet",
    );
  });

  it("draws the host's monogram in its tone, as decoration", async () => {
    renderPage();
    await screen.findByText("with Maître Accord");
    const mark = card("genderSnap").querySelector("[data-host-mark]");
    expect(mark).toHaveAttribute("data-host-mark", "grammar-coach");
    expect(mark).toHaveAttribute("aria-hidden", "true");
    expect(mark).toHaveAttribute("data-monogram", "MA");
    expect(mark).toHaveTextContent("");
    expect(mark.className).toMatch(/bg-accent-600/);
    expect(card("matchPairs").querySelector("[data-host-mark]").className).toMatch(/bg-ok-600/);
    expect(card("wordScramble").querySelector("[data-host-mark]").className).toMatch(/bg-warn-600/);
    // The keyword pills take the host's wash; with no host, a neutral one.
    expect(within(card("genderSnap")).getByText("10 words").className).toMatch(/bg-accent-50/);
    expect(within(card("listening")).getByText("8 words").className).toMatch(/bg-surface-100/);
  });

  it("a game whose agent is missing shows a neutral mark and no host line", async () => {
    renderPage();
    await screen.findByText("with Maître Accord");
    const listening = card("listening");
    expect(listening.querySelector("[data-host-mark]")).toHaveAttribute("data-host-mark", "neutral");
    expect(listening).toHaveAccessibleName("Listening Challenge Listening, 8 words, Typing Not played yet");
  });

  it("with no agents at all (the list failed), every card has the neutral mark", async () => {
    api.getAgents.mockRejectedValue(new Error("down"));
    renderPage();
    await screen.findByText("Last time: 7 of 10, yesterday");
    await vi.waitFor(() =>
      expect(list().querySelectorAll('[data-host-mark="neutral"]')).toHaveLength(6),
    );
    expect(screen.queryByText(/^with /)).not.toBeInTheDocument();
  });

  it("a game never played says so", async () => {
    renderPage();
    await screen.findByText("Last time: 7 of 10, yesterday");
    expect(within(card("matchPairs")).getByText("Not played yet")).toBeInTheDocument();
    expect(screen.getAllByText("Not played yet")).toHaveLength(5);
  });

  it("when the results cannot load, no card claims a result", async () => {
    let fail;
    api.getMiniGameResults.mockReturnValue(new Promise((_, reject) => (fail = reject)));
    renderPage();
    await screen.findByText("with Maître Accord");
    // Settle the failure, then look: every result line is empty and hidden.
    await act(async () => {
      fail(new Error("down"));
    });
    expect(screen.queryByText("Not played yet")).not.toBeInTheDocument();
    expect(screen.queryByText(/^Last time/)).not.toBeInTheDocument();
    IDS.forEach((id) => {
      const last = card(id).querySelector("[id$='-last']");
      expect(last).toHaveAttribute("aria-hidden", "true");
      expect(last.textContent.trim()).toBe("");
      expect(card(id)).toHaveAccessibleName(expect.not.stringMatching(/Not played|Last time/));
    });
  });

  it("Match pairs says its pairs and moves, as its own end did, not a score", async () => {
    api.getMiniGameResults.mockResolvedValue({
      data: { results: { match_pairs: { score: 6, total: 12, moves: 14, played_at: yesterday() } } },
    });
    renderPage();
    expect(await within(list()).findByText("Last time: all 6 pairs in 14 moves, yesterday")).toBeInTheDocument();
    expect(screen.queryByText(/6 of 12/)).not.toBeInTheDocument();
  });

  it("a Match pairs round saved without moves says only the pairs", async () => {
    api.getMiniGameResults.mockResolvedValue({
      data: { results: { match_pairs: { score: 12, total: 12, moves: null, played_at: yesterday() } } },
    });
    await i18n.changeLanguage("fr");
    renderPage();
    expect(await within(list()).findByText("La dernière fois : les 6 paires, hier")).toBeInTheDocument();
  });

  it("in French, Match pairs counts coups", async () => {
    api.getMiniGameResults.mockResolvedValue({
      data: { results: { match_pairs: { score: 6, total: 12, moves: 14, played_at: yesterday() } } },
    });
    await i18n.changeLanguage("fr");
    renderPage();
    expect(await within(list()).findByText("La dernière fois : les 6 paires en 14 coups, hier")).toBeInTheDocument();
  });

  it("the length is the learner's own setting", async () => {
    authValue = { user: { target_language: "fr", preferences: { match_pairs_count: 4, speed_round_timer: 30 } } };
    renderPage();
    await screen.findByText("with Maître Accord");
    expect(within(card("matchPairs")).getByText("4 pairs")).toBeInTheDocument();
    expect(within(card("speedRound")).getByText("30 seconds")).toBeInTheDocument();
  });

  it("cards share a height in a grid of one column on a phone, two, then three", async () => {
    renderPage();
    await screen.findByText("with Maître Accord");
    expect(list().className).toMatch(/\bsm:auto-rows-fr\b/);
    expect(list().className).toMatch(/\bgrid-cols-1\b/);
    expect(list().className).toMatch(/\bsm:grid-cols-2\b/);
    expect(list().className).toMatch(/\blg:grid-cols-3\b/);
    cards().forEach((a) => expect(a.className).toMatch(/\bh-full\b/));
  });

  it("for a learner of English, Gender snap is dimmed under Coming soon", async () => {
    authValue = { user: { target_language: "en" } };
    renderPage();
    await screen.findByText("with Maître Accord");
    within(list())
      .getAllByRole("listitem")
      .forEach((item, i) => {
        const badge = within(item).queryByLabelText(en.common.comingSoon);
        if (IDS[i] === "genderSnap") expect(badge).toBeInTheDocument();
        else expect(badge).not.toBeInTheDocument();
      });
  });

  it("a learner of French sees no Coming soon", async () => {
    renderPage();
    await screen.findByText("with Maître Accord");
    expect(screen.queryByLabelText(en.common.comingSoon)).not.toBeInTheDocument();
  });

  it("speaks French with tu, with the same keys, host, keywords and result included", async () => {
    expect(keyPaths(fr.miniGames)).toEqual(keyPaths(en.miniGames));
    expect(fr.miniGames.line).not.toMatch(/vous/i);
    await i18n.changeLanguage("fr");
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: fr.miniGames.title })).toBeInTheDocument();
    expect(screen.getByText(fr.miniGames.line)).toBeInTheDocument();
    await screen.findByText("La dernière fois : 7 sur 10, hier");
    expect(card("wordScramble")).toHaveAccessibleName(
      "Mots mélangés avec Chasseur Malin Vocabulaire, 8 mots, Au doigt ou au clavier La dernière fois : 7 sur 10, hier",
    );
    expect(within(card("matchPairs")).getByText("Pas encore joué")).toBeInTheDocument();
    expect(within(card("speedRound")).getByText("45 secondes")).toBeInTheDocument();
  });
});
