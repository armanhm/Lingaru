import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import en from "../../../locales/en.json";
import fr from "../../../locales/fr.json";
import { readFileSync } from "node:fs";
import GlassMenu from "../GlassMenu";

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <GlassMenu />
    </MemoryRouter>,
  );
}

const PLACE_NAMES = [
  en.shell.places.today,
  en.shell.places.practice,
  en.shell.places.read,
  en.shell.places.ask,
  en.shell.places.you,
];

describe("GlassMenu", () => {
  it("the menu has five places in order, inside a labelled nav", () => {
    renderAt("/today");
    const nav = screen.getByRole("navigation", { name: en.layout.mainNav });
    const links = within(nav).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("aria-label"))).toEqual(PLACE_NAMES);
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/today", "/practice", "/read", "/ask", "/you"]);
    // A drawn icon in each, never an emoji.
    for (const link of links) expect(link.querySelector("svg")).not.toBeNull();
    expect(nav.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it("is a floating glass bar at the bottom centre", () => {
    renderAt("/today");
    const nav = screen.getByRole("navigation", { name: en.layout.mainNav });
    expect(nav).toHaveClass("glass", "fixed", "rounded-full", "left-1/2", "-translate-x-1/2");
  });

  it("marks the current place for deep pages", () => {
    const cases = [
      ["/practice/dictation", en.shell.places.practice],
      ["/news/3", en.shell.places.read],
      ["/settings", en.shell.places.you],
      ["/assistant", en.shell.places.ask],
      ["/", en.shell.places.today],
    ];
    for (const [path, name] of cases) {
      const { unmount } = renderAt(path);
      const current = document.querySelectorAll('[aria-current="page"]');
      expect(current, path).toHaveLength(1);
      expect(current[0]).toHaveAttribute("aria-label", name);
      // The lighter pill.
      expect(current[0]).toHaveClass("bg-(--glass-edge)");
      unmount();
    }
  });

  it("marks no place on the dictionary page", () => {
    renderAt("/dictionary");
    expect(document.querySelector('[aria-current="page"]')).toBeNull();
  });

  it("has a short label for narrow screens, in both languages", () => {
    renderAt("/today");
    for (const key of ["today", "practice", "read", "ask", "you"]) {
      expect(en.shell.placesShort[key]).toBeTruthy();
      expect(fr.shell.placesShort[key]).toBeTruthy();
      expect(fr.shell.placesShort[key].length).toBeLessThanOrEqual(9);
    }
    const nav = screen.getByRole("navigation", { name: en.layout.mainNav });
    const short = [...nav.querySelectorAll("[data-short-label]")].map((el) => el.textContent);
    expect(short).toEqual(["today", "practice", "read", "ask", "you"].map((k) => en.shell.placesShort[k]));
  });

  it("sits inside the space the shell keeps free for it (--menu-clearance)", () => {
    const css = readFileSync("src/index.css", "utf8");
    const clearance = css.match(/--menu-clearance:\s*calc\((\d+(?:\.\d+)?)rem \+ env\(safe-area-inset-bottom\)\)/);
    expect(clearance).not.toBeNull();
    // The menu: 1rem from the bottom, about 3.75rem tall; the space covers both.
    expect(Number(clearance[1])).toBeGreaterThanOrEqual(5);
    renderAt("/today");
    expect(screen.getByRole("navigation", { name: en.layout.mainNav })).toHaveClass(
      "bottom-[calc(1rem+env(safe-area-inset-bottom))]",
    );
  });
});
