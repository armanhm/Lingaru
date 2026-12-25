import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../../i18n";
import en from "../../../locales/en.json";
import fr from "../../../locales/fr.json";
import SidePanel from "../SidePanel";
import { hubPagesForUser } from "../places";

const french = { mode: "general", target_language: "fr" };
const text = (key, locale = en) => key.split(".").reduce((o, k) => o[k], locale);

function show(props = {}) {
  const onChoose = vi.fn();
  const place = props.place ?? "practice";
  render(
    <MemoryRouter initialEntries={[props.current ?? "/today"]}>
      <SidePanel id="its-id" place={place} pages={hubPagesForUser(place, french)} current="/today" onChoose={onChoose} {...props} />
    </MemoryRouter>,
  );
  return onChoose;
}
const panel = () => document.getElementById("its-id");
const links = () => within(panel()).getAllByRole("link");
const marked = () => [...panel().querySelectorAll("[aria-current]")].map((a) => [a.getAttribute("href"), a.getAttribute("aria-current")]);

describe("SidePanel", () => {
  it("is a group with the place's name, and says how many pages it has", () => {
    show();
    expect(screen.getByRole("group", { name: "Practice" })).toBe(panel());
    expect(panel()).toHaveClass("side-panel", "glass-menu", "fixed", "z-40");
    expect(within(panel()).getByText("7 pages")).toBeInTheDocument();
  });

  it("one page is not called pages", () => {
    show({ pages: hubPagesForUser("ask", french).slice(0, 1), place: "ask" });
    expect(within(panel()).getByText("1 page")).toBeInTheDocument();
  });

  it("each page is a link with its drawn icon, its name and a few words", () => {
    show();
    const pages = hubPagesForUser("practice", french);
    expect(links()).toHaveLength(pages.length + 1);
    for (const [i, { to, labelKey, hintKey }] of pages.entries()) {
      const link = links()[i];
      expect(link).toHaveAttribute("href", to);
      expect(link).toHaveAccessibleName(`${text(labelKey)} ${text(hintKey)}`);
      expect(link.querySelector("svg")).not.toBeNull();
    }
  });

  it("ends with the overview, the place's own page", () => {
    show();
    const last = links().at(-1);
    expect(last).toHaveAttribute("href", "/practice");
    expect(last).toHaveTextContent(/^Overview$/);
    expect(last).toHaveAccessibleName("Practice: overview");
    expect(last.querySelector("svg")).not.toBeNull();
  });

  it("marks the page one is on, the listed page above it, or the overview", () => {
    show({ current: "/practice/srs" });
    expect(marked()).toEqual([["/practice/srs", "page"]]);
    // Its icon stands on the chosen fill alone, as the contrast tests have it.
    const tiles = [...panel().querySelectorAll(".side-tile")];
    const plain = tiles.filter((tile) => !tile.classList.contains("bg-(--menu-hover)"));
    expect(plain.map((tile) => tile.closest("a").getAttribute("href"))).toEqual(["/practice/srs"]);
  });
  it("marks a listed page as not the page itself when one is under it", () => {
    show({ current: "/mini-games/match-pairs" });
    expect(marked()).toEqual([["/mini-games", "true"]]);
  });
  it("marks the overview on the place's own page only", () => {
    show({ current: "/practice" });
    expect(marked()).toEqual([["/practice", "page"]]);
  });
  it("marks nothing for a page elsewhere, or one it does not list", () => {
    show({ current: "/practice/quiz/3" });
    expect(marked()).toEqual([]);
  });

  it("tells of every choice", async () => {
    const user = userEvent.setup();
    const onChoose = show();
    await user.click(links()[0]);
    await user.click(links().at(-1));
    expect(onChoose).toHaveBeenCalledTimes(2);
  });

  it("speaks French, with no word of English", async () => {
    await i18n.changeLanguage("fr");
    try {
      show();
      expect(screen.getByRole("group", { name: "S'entraîner" })).toBe(panel());
      expect(links().at(-1)).toHaveAccessibleName("S'entraîner : vue d'ensemble");
      const first = hubPagesForUser("practice", french)[0];
      expect(links()[0]).toHaveTextContent(text(first.hintKey, fr));
    } finally {
      await i18n.changeLanguage("en");
    }
  });
});
