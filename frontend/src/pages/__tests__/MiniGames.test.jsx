import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";
import { shellRoute } from "../../test/routeTable";
import { keyPaths } from "../../test/localeKeys";

let authValue;
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authValue }));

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

const renderPage = () =>
  render(
    <MemoryRouter>
      <MiniGames />
    </MemoryRouter>,
  );

beforeEach(() => {
  authValue = { user: { target_language: "fr" } };
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("MiniGames", () => {
  it("is a library on the sky", () => {
    expect(shellRoute("mini-games")).toEqual({
      element: "<Surface sky><MiniGames /></Surface>",
      inGroup: false,
    });
  });

  it("lists the six games as tiles, each a link to its game", () => {
    renderPage();
    const links = within(screen.getByRole("list", { name: en.miniGames.listLabel })).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(HREFS);
    IDS.forEach((id, i) => {
      const line = `${en.miniGames.tags[id]} · ${en.miniGames.descriptions[id]}`;
      expect(links[i]).toHaveAccessibleName(`${en.miniGames.names[id]} ${line}`);
    });
  });

  it("for a learner of English, Gender snap is dimmed under Coming soon", () => {
    authValue = { user: { target_language: "en" } };
    renderPage();
    const items = within(screen.getByRole("list", { name: en.miniGames.listLabel })).getAllByRole("listitem");
    items.forEach((item, i) => {
      const badge = within(item).queryByLabelText(en.common.comingSoon);
      if (IDS[i] === "genderSnap") expect(badge).toBeInTheDocument();
      else expect(badge).not.toBeInTheDocument();
    });
  });

  it("a learner of French sees no Coming soon", () => {
    renderPage();
    expect(screen.queryByLabelText(en.common.comingSoon)).not.toBeInTheDocument();
  });

  it("speaks French with tu, with the same keys", async () => {
    expect(keyPaths(fr.miniGames)).toEqual(keyPaths(en.miniGames));
    expect(fr.miniGames.line).not.toMatch(/vous/i);
    await i18n.changeLanguage("fr");
    renderPage();
    expect(screen.getByRole("heading", { level: 1, name: fr.miniGames.title })).toBeInTheDocument();
    expect(screen.getByText(fr.miniGames.line)).toBeInTheDocument();
  });
});
