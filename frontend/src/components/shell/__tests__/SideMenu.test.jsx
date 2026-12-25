import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { lazy, use, useState } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { readFileSync } from "node:fs";
import en from "../../../locales/en.json";
import fr from "../../../locales/fr.json";

const authValue = { user: {}, logout: vi.fn() };
vi.mock("../../../contexts/AuthContext", () => ({ useAuth: () => authValue }));
vi.mock("../../OnboardingModal", () => ({ default: () => null }));
vi.mock("../../../hooks/useFlashcardOutbox", () => ({ useSendFlashcardAnswers: vi.fn() }));

import Layout from "../../Layout";
import Surface from "../Surface";
import { hubPagesForUser } from "../places";
import { useMenuGlass } from "../../../hooks/useMenuGlass";
import { setSavedMenuPosition } from "../../../hooks/useMenuPosition";

const root = document.documentElement;
const words = en.shell.side;
const text = (key) => key.split(".").reduce((o, k) => o[k], en);

// A screen of `width` rem that can change size, as the browser tells it.
function screenOf(width, { reduce = false } = {}) {
  let now = width;
  const listeners = new Set();
  window.matchMedia = vi.fn((query) => ({
    get matches() {
      const min = query.match(/min-width: (\d+)rem/);
      if (min) return now >= Number(min[1]);
      return query.includes("prefers-reduced-motion: reduce") ? reduce : false;
    },
    media: query,
    addEventListener: (_, fn) => listeners.add(fn),
    removeEventListener: (_, fn) => listeners.delete(fn),
  }));
  return (next) => {
    now = next;
    act(() => listeners.forEach((fn) => fn()));
  };
}

function Page() {
  const { pathname } = useLocation();
  const go = useNavigate();
  // Another user of the Clear glass choice, as Settings is.
  const [clear, setClear] = useMenuGlass();
  return (
    <>
      <input type="checkbox" aria-label="glass on the page" checked={clear} onChange={(e) => setClear(e.target.checked)} />
      <p data-testid="where">{pathname}</p>
      <button type="button" onClick={() => go("/ask")}>on the page</button>
      <button type="button" onClick={() => go(FOCUS_PAGE)}>to the exercise</button>
      <button type="button" onClick={() => go(-1)}>back</button>
      <button type="button" onClick={() => go(1)}>forward</button>
    </>
  );
}
const press = (name) => fireEvent.click(screen.getByText(name));

// The one page in focus here; the menu steps aside on it.
const FOCUS_PAGE = "/practice/dictation";
function Screen() {
  const { pathname } = useLocation();
  return <Surface sky focus={pathname === FOCUS_PAGE}><Page /></Surface>;
}

function renderAt(path = "/today") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="*" element={<Screen />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

const nav = () => screen.getByRole("navigation", { name: en.layout.mainNav });
const reachable = (el) => Boolean(el) && !el.closest("[inert]");
const button = (name) => within(nav()).queryAllByRole("button", { name }).find(reachable) ?? null;
const closeButton = () => button(words.close);
const openButton = () => button(words.open);
const menu = () => nav().querySelector(".side-menu");
// Today is a link; the others are buttons that open their pages beside the menu.
const place = (key) => within(nav()).getByRole(key === "today" ? "link" : "button", { name: en.shell.places[key] });
const panel = () => nav().querySelector(".side-panel");
const openPanel = (key) => {
  if (place(key).getAttribute("aria-expanded") !== "true") fireEvent.click(place(key));
  return panel();
};
const rows = () => within(panel()).getAllByRole("link");
// The pages of the open panel: every row but the last, the overview.
const pages = () => rows().slice(0, -1);
const pageAt = (href) => rows().find((a) => a.getAttribute("href") === href);
const glass = () => within(nav()).getByRole("switch", { name: en.settings.menu.clearGlass.label });
const light = () => nav().querySelector("[data-menu-indicator]");
// The layer over the page; whether it puts the page out of focus (blurred).
const beside = () => document.querySelector("[data-menu-beside]");
const clickBeside = async (user) => {
  // user.click(null) would press again where the pointer was.
  expect(beside()).not.toBeNull();
  await user.click(beside());
};
const blurred = () => Boolean(beside()?.classList.contains("page-behind"));

beforeEach(() => {
  localStorage.clear();
  authValue.user = { username: "ada", mode: "general", target_language: "fr", preferences: { menu_position: "left" } };
  screenOf(90);
});
afterEach(() => {
  delete window.matchMedia;
  delete Element.prototype.animate;
  for (const name of ["data-menu", "data-menu-side", "data-menu-moving"]) root.removeAttribute(name);
});

describe("SideMenu, open", () => {
  it("starts open: one landmark with the wordmark, the language, the search, the five places and the glass", () => {
    renderAt("/today");
    expect(screen.getAllByRole("navigation")).toHaveLength(1);
    // The landmark has no look of its own: glass inside glass sees no page.
    expect(nav()).not.toHaveAttribute("class");
    expect(menu()).toHaveClass("glass-menu", "fixed", "z-40");
    expect(nav()).toHaveAttribute("data-position", "left");
    expect(nav()).toHaveAttribute("data-open", "true");
    expect(root).toHaveAttribute("data-menu-side", "open");
    expect(within(nav()).getByRole("link", { name: "Lingaru" })).toHaveAttribute("href", "/");
    const five = ["today", "practice", "read", "ask", "you"].map(place);
    expect(five[0]).toHaveAttribute("href", "/today");
    expect(five[0]).not.toHaveAttribute("aria-expanded");
    for (const b of five.slice(1)) {
      expect(b).toHaveAttribute("aria-expanded", "false");
      // It names the panel only while there is one.
      expect(b).not.toHaveAttribute("aria-controls");
    }
    for (const a of five) expect(a.querySelector("svg")).not.toBeNull();
    expect(button(words.search)).not.toBeNull();
    expect(reachable(glass())).toBe(true);
    expect(closeButton()).toHaveAttribute("aria-expanded", "true");
    expect(openButton()).toBeNull();
    expect(nav().textContent).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it("marks the page one is on, and its place", () => {
    const { unmount } = renderAt("/progress/mistakes");
    openPanel("you");
    const marked = [...nav().querySelectorAll('[aria-current="page"]')];
    expect(marked.map((a) => a.getAttribute("href"))).toEqual(["/progress/mistakes"]);
    expect(marked[0]).toHaveClass("text-(--menu-label-on)", "bg-(--item-chosen)");
    // The pointer never takes the chosen page's colour away.
    expect(marked[0].className).not.toMatch(/hover:bg/);
    expect(place("you")).toHaveAttribute("aria-current", "true");
    unmount();
    renderAt("/practice");
    expect([...nav().querySelectorAll("[aria-current]")]).toEqual([place("practice")]);
    expect(place("practice")).toHaveAttribute("aria-current", "page");
  });

  it("a page deeper than those listed marks the listed one without calling it the page itself", () => {
    renderAt("/news/3");
    openPanel("read");
    expect(nav().querySelector('[aria-current="page"]')).toBeNull();
    expect(pageAt("/news")).toHaveAttribute("aria-current", "true");
  });

  it("Search a word is the first row under the wordmark, and opens the same search as the round button", async () => {
    const user = userEvent.setup();
    renderAt("/today");
    const inOrder = [...menu().querySelectorAll("a, button")].filter(reachable);
    expect(inOrder.slice(0, 4)).toEqual([
      within(nav()).getByRole("link", { name: "Lingaru" }), closeButton(), button(words.search), place("today"),
    ]);
    expect(button(words.search)).toHaveTextContent(words.search);
    await user.click(button(words.search));
    expect(screen.getAllByRole("dialog", { name: en.shell.searchDictionary })).toHaveLength(1);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button(words.search)).toHaveFocus();
  });

  it("Clear glass is the last row, one choice with the switch in Settings, and is not in the strip", async () => {
    const user = userEvent.setup();
    renderAt("/today");
    const onPage = screen.getByRole("checkbox", { name: "glass on the page" });
    expect([...menu().querySelectorAll("a, button")].filter(reachable).at(-1)).toBe(glass());
    expect(glass()).not.toBeChecked();
    await user.click(glass());
    expect(glass()).toBeChecked();
    expect(onPage).toBeChecked();
    expect(root).toHaveAttribute("data-menu-glass", "clear");
    await user.click(onPage);
    expect(glass()).not.toBeChecked();
    expect(root).not.toHaveAttribute("data-menu-glass");
    await user.click(closeButton());
    expect(reachable(glass())).toBe(false);
  });

  it("long names wrap: nothing in the menu is cut or kept on one line", () => {
    renderAt("/you");
    openPanel("you");
    for (const el of nav().querySelectorAll("a span, button span")) {
      expect(el.className).not.toMatch(/truncate|whitespace-nowrap|line-clamp/);
    }
  });
});

describe("SideMenu, the panel of a place", () => {
  it("opens beside the menu, never inside it, with the pages of the place's own page for this learner", () => {
    const learners = [
      { mode: "general", target_language: "fr" },
      { mode: "exam", target_language: "fr", tcf_target_nclc: 7 },
      { mode: "general", target_language: "en" },
    ];
    for (const learner of learners) {
      authValue.user = { username: "ada", preferences: { menu_position: "left" }, ...learner };
      const { unmount } = renderAt("/today");
      expect(panel()).toBeNull();
      for (const key of ["practice", "read", "ask", "you"]) {
        openPanel(key);
        expect(nav().querySelectorAll(".side-panel")).toHaveLength(1);
        expect(menu().nextElementSibling).toBe(panel());
        expect(panel()).toHaveClass("glass-menu", "fixed", "z-40");
        const expected = hubPagesForUser(key, authValue.user);
        expect(pages().map((a) => a.getAttribute("href"))).toEqual(expected.map((it) => it.to));
        for (const [i, a] of pages().entries()) expect(a).toHaveTextContent(text(expected[i].labelKey));
      }
      expect(within(nav()).queryByText(en.nav.logout)).toBeNull();
      unmount();
    }
  });

  it("a click goes nowhere; another place changes the panel; the same place closes it", async () => {
    const user = userEvent.setup();
    renderAt("/news/3");
    await user.click(place("practice"));
    expect(place("practice")).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById(place("practice").getAttribute("aria-controls"))).toBe(panel());
    expect(panel()).toHaveTextContent("7 pages");
    await user.click(place("you"));
    expect(place("practice")).toHaveAttribute("aria-expanded", "false");
    expect(place("practice")).not.toHaveAttribute("aria-controls");
    expect(place("you")).toHaveAttribute("aria-expanded", "true");
    expect(document.getElementById(place("you").getAttribute("aria-controls"))).toBe(panel());
    expect(pageAt("/settings")).toBeDefined();
    await user.click(place("you"));
    expect(panel()).toBeNull();
    expect(place("you")).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByTestId("where")).toHaveTextContent("/news/3");
  });

  it("the strip opens the same panel from its icons, and shows no name while it is open", async () => {
    const user = userEvent.setup();
    localStorage.setItem("menu-side", "closed");
    renderAt("/today");
    const tip = () => document.querySelector("[data-menu-tip]");
    await user.hover(place("read"));
    expect(tip()).not.toBeNull();
    await user.click(place("read"));
    expect(nav()).toHaveAttribute("data-open", "false");
    expect(pages().map((a) => a.getAttribute("href"))).toEqual(hubPagesForUser("read", authValue.user).map((it) => it.to));
    expect(tip()).toBeNull();
    await user.hover(place("ask"));
    expect(tip()).toBeNull();
  });

  it("closes on every choice: a page, the page one is on, the overview, Today, the wordmark, the search", async () => {
    const user = userEvent.setup();
    renderAt("/today");
    const where = () => screen.getByTestId("where").textContent;
    openPanel("you");
    await user.click(pageAt("/my-notes"));
    expect([where(), panel()]).toEqual(["/my-notes", null]);
    openPanel("you");
    await user.click(pageAt("/my-notes"));
    expect([where(), panel()]).toEqual(["/my-notes", null]);
    openPanel("read");
    await user.click(rows().at(-1));
    expect([where(), panel()]).toEqual(["/read", null]);
    openPanel("read");
    await user.click(place("today"));
    expect([where(), panel()]).toEqual(["/today", null]);
    openPanel("read");
    await user.click(place("today"));
    expect([where(), panel()]).toEqual(["/today", null]);
    openPanel("read");
    await user.click(within(nav()).getByRole("link", { name: "Lingaru" }));
    expect([where(), panel()]).toEqual(["/", null]);
    openPanel("read");
    await user.click(button(words.search));
    expect(screen.getByRole("dialog", { name: en.shell.searchDictionary })).toBeInTheDocument();
    // The dialog hides the shell from the queries by role.
    expect(document.querySelector(".side-panel")).toBeNull();
    await user.keyboard("{Escape}");
    // The wide menu itself stays open through all of it.
    expect(nav()).toHaveAttribute("data-open", "true");
  });

  it("belongs to the page it was opened on: another page closes it, and going back does not bring it again", () => {
    renderAt("/today");
    openPanel("practice");
    press("on the page");
    expect(panel()).toBeNull();
    press("back");
    expect(panel()).toBeNull();
    press("forward");
    expect(panel()).toBeNull();
  });

  it("stays while the menu closes to the strip and opens again", async () => {
    const user = userEvent.setup();
    renderAt("/today");
    openPanel("practice");
    await user.click(closeButton());
    expect(panel()).not.toBeNull();
    await user.click(openButton());
    expect(panel()).not.toBeNull();
  });
});

// What lies under what: the number of the z- class, or for the header that of the
// bars in it (--bar-layer, shell/BarGlass.jsx), which has no z-index of its own.
const height = (el) => Number([...el.classList].join(" ").match(/(?:\bz-|\[--bar-layer:)(\d+)/)[1]);

describe("SideMenu, the page behind the panel", () => {
  it("a layer over the whole page, the header too, puts it out of focus; only the menu and the panel stay sharp", () => {
    renderAt("/today");
    expect(beside()).toBeNull();
    openPanel("practice");
    expect(beside()).toHaveClass("fixed", "inset-0");
    expect(blurred()).toBe(true);
    expect(beside()).toHaveAttribute("aria-hidden", "true");
    expect(height(beside())).toBeGreaterThan(height(document.querySelector("header")));
    expect(height(beside())).toBeLessThan(height(menu()));
    expect(height(beside())).toBeLessThan(height(panel()));
    // Beside them, not around them, and nothing on the page is blurred itself.
    expect(beside()).toBeEmptyDOMElement();
    expect(screen.getByRole("main").className).not.toMatch(/blur|filter|page-behind/);
    const same = beside();
    openPanel("read");
    expect(beside()).toBe(same);
    fireEvent.click(place("read"));
    expect(beside()).toBeNull();
  });

  it("is clear while only the menu lies over the page", async () => {
    screenOf(70);
    const user = userEvent.setup();
    renderAt("/today");
    await user.click(openButton());
    expect(beside()).not.toBeNull();
    expect(blurred()).toBe(false);
    expect(height(beside())).toBeGreaterThan(height(document.querySelector("header")));
    await user.click(place("read"));
    expect(blurred()).toBe(true);
    await user.click(place("read"));
    expect(beside()).not.toBeNull();
    expect(blurred()).toBe(false);
  });

  it("a click beside the panel closes it, presses nothing on the page, and the focus goes to the place", async () => {
    const user = userEvent.setup();
    renderAt("/today");
    await user.click(place("read"));
    act(() => rows()[2].focus());
    await clickBeside(user);
    expect(panel()).toBeNull();
    expect(beside()).toBeNull();
    expect(place("read")).toHaveFocus();
    expect(screen.getByTestId("where")).toHaveTextContent("/today");
    // The wide menu is not in the way: it stays open.
    expect(nav()).toHaveAttribute("data-open", "true");
  });

  it("the focus goes to the place also when a click in the panel had left it nowhere", async () => {
    const user = userEvent.setup();
    renderAt("/today");
    await user.click(place("read"));
    act(() => document.activeElement.blur());
    await clickBeside(user);
    expect(place("read")).toHaveFocus();
  });

  it("over the page one click closes the panel and the menu", async () => {
    screenOf(70);
    const user = userEvent.setup();
    renderAt("/today");
    await user.click(openButton());
    await user.click(place("you"));
    await clickBeside(user);
    expect(panel()).toBeNull();
    expect(nav()).toHaveAttribute("data-open", "false");
    expect(beside()).toBeNull();
    expect(place("you")).toHaveFocus();
  });

  it("the page changes by itself or by Back: no panel and no layer, and Forward brings neither", () => {
    renderAt("/today");
    press("on the page");
    openPanel("practice");
    expect(blurred()).toBe(true);
    for (const step of ["back", "forward", "back"]) {
      press(step);
      expect(panel()).toBeNull();
      expect(beside()).toBeNull();
    }
    openPanel("practice");
    press("on the page");
    expect(panel()).toBeNull();
    expect(beside()).toBeNull();
  });

  it("the window gets narrower, or the menu goes elsewhere: no panel and no layer is left behind", () => {
    const resize = screenOf(90);
    renderAt("/today");
    // To the strip, to the phone's menu, and back.
    for (const width of [70, 50]) {
      openPanel("practice");
      expect(blurred()).toBe(true);
      resize(width);
      expect(document.querySelector(".side-panel")).toBeNull();
      expect(beside()).toBeNull();
      resize(90);
      expect(document.querySelector(".side-panel")).toBeNull();
      expect(beside()).toBeNull();
    }
    for (const position of ["top", "bottom"]) {
      openPanel("practice");
      act(() => setSavedMenuPosition(position));
      expect(document.querySelector(".side-panel")).toBeNull();
      expect(beside()).toBeNull();
      act(() => setSavedMenuPosition("left"));
      expect(panel()).toBeNull();
      expect(beside()).toBeNull();
    }
  });

  it("an exercise chosen from the panel has the whole width at once, with no layer over it", async () => {
    const user = userEvent.setup();
    for (const width of [90, 70]) {
      screenOf(width);
      const { unmount } = renderAt("/today");
      openPanel("practice");
      await user.click(pageAt(FOCUS_PAGE));
      expect(screen.getByTestId("where")).toHaveTextContent(FOCUS_PAGE);
      expect(beside()).toBeNull();
      expect(document.querySelector(".side-panel")).toBeNull();
      // The focus attribute takes the menu's room away (index.css), and nothing moves.
      expect(root).toHaveAttribute("data-chrome", "focus");
      expect(root).not.toHaveAttribute("data-menu-moving");
      press("back");
      expect(beside()).toBeNull();
      expect(panel()).toBeNull();
      unmount();
    }
  });

  it("the layer has the page's own colours by day and by night, a blur and a short fade", () => {
    const css = readFileSync("src/index.css", "utf8");
    const from = css.indexOf("@utility page-behind {");
    const rule = css.slice(from, css.indexOf("\n}", from));
    expect(rule).toMatch(/background-color: var\(--page-behind\);\s*-webkit-backdrop-filter: blur\(7px\);\s*backdrop-filter: blur\(7px\);/);
    expect(rule).toMatch(/animation: page-behind-in 0\.2s /);
    expect(css).toMatch(/:root \{\s*--page-behind: rgba\(18, 30, 44, 0\.1\);/);
    expect(css).toMatch(/\.dark \{\s*--page-behind: rgba\(3, 7, 16, 0\.34\);/);
    // Without blur and with reduced transparency only the colour is left.
    expect(css.match(/\.page-behind \{\s*-webkit-backdrop-filter: none;\s*backdrop-filter: none;\s*\}/g)).toHaveLength(2);
    // Reduced motion ends every animation at once.
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{\s*\*,[^}]*animation-duration: 0\.01ms !important;/);
  });
});

describe("SideMenu, the panel by keyboard", () => {
  it("Escape closes the panel, the focus back on its place, and the wide menu stays", async () => {
    const user = userEvent.setup();
    renderAt("/today");
    act(() => place("read").focus());
    await user.keyboard("{Enter}");
    await user.tab();
    expect(rows()[0]).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(panel()).toBeNull();
    expect(beside()).toBeNull();
    expect(place("read")).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(nav()).toHaveAttribute("data-open", "true");
  });

  it("over the page the first Escape closes the panel, the second the menu", async () => {
    screenOf(70);
    const user = userEvent.setup();
    renderAt("/today");
    await user.click(openButton());
    await user.click(place("read"));
    await user.keyboard("{Escape}");
    expect(panel()).toBeNull();
    expect(nav()).toHaveAttribute("data-open", "true");
    expect(place("read")).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(nav()).toHaveAttribute("data-open", "false");
    expect(beside()).toBeNull();
    expect(place("read")).toHaveFocus();
  });

  it("Tab goes from the place into its panel and on to what follows the place; Shift+Tab the same way back", async () => {
    const user = userEvent.setup();
    renderAt("/today");
    act(() => place("read").focus());
    await user.keyboard("{Enter}");
    const stops = [...rows(), place("ask")];
    for (const el of stops) {
      await user.tab();
      expect(el).toHaveFocus();
    }
    expect(panel()).not.toBeNull();
    for (const el of [...stops.slice(0, -1).reverse(), place("read"), place("practice")]) {
      await user.tab({ shift: true });
      expect(el).toHaveFocus();
    }
  });

  it("Tab is the same in the strip and in the menu that lies over the page", async () => {
    const user = userEvent.setup();
    const cases = [
      { width: 90, open: false },
      { width: 70, open: false },
      { width: 70, open: true },
    ];
    for (const { width, open } of cases) {
      screenOf(width);
      localStorage.setItem("menu-side", "closed");
      const { unmount } = renderAt("/today");
      if (open) await user.click(openButton());
      expect(nav()).toHaveAttribute("data-open", String(open));
      act(() => place("you").focus());
      await user.keyboard("{Enter}");
      const inside = [place("you"), ...rows(), open ? glass() : openButton()];
      for (const el of inside.slice(1)) {
        await user.tab();
        expect(el).toHaveFocus();
      }
      for (const el of [...inside.slice(0, -1).reverse(), place("ask")]) {
        await user.tab({ shift: true });
        expect(el).toHaveFocus();
      }
      expect(panel()).not.toBeNull();
      // Past the end: the page, with nothing of the menu left over it.
      act(() => inside.at(-1).focus());
      await user.tab();
      expect(panel()).toBeNull();
      // jsdom does not know `inert`: step over what the browser skips.
      while (!reachable(document.activeElement)) await user.tab();
      expect(screen.getByRole("button", { name: en.shell.searchDictionary })).toHaveFocus();
      expect(beside()).toBeNull();
      expect(nav()).toHaveAttribute("data-open", "false");
      unmount();
    }
  });

  it("leaves Ctrl+Tab and Cmd+Tab to the browser and the system; Option+Tab is Safari's Tab", () => {
    renderAt("/today");
    openPanel("you");
    // The last stop of the menu too, where Tab closes the panel.
    for (const from of [place("you"), glass()]) {
      act(() => from.focus());
      for (const held of [{ ctrlKey: true }, { metaKey: true }, { ctrlKey: true, shiftKey: true }]) {
        // fireEvent answers false when the press was taken from the browser.
        expect(fireEvent.keyDown(from, { key: "Tab", ...held })).toBe(true);
        expect(from).toHaveFocus();
        expect(panel()).not.toBeNull();
      }
    }
    act(() => place("you").focus());
    expect(fireEvent.keyDown(place("you"), { key: "Tab", altKey: true })).toBe(false);
    expect(rows()[0]).toHaveFocus();
  });

  it("after the last place comes the end of the menu, then the page, never the panel again", async () => {
    const user = userEvent.setup();
    renderAt("/today");
    await user.click(place("you"));
    act(() => rows().at(-1).focus());
    await user.tab();
    expect(glass()).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: en.shell.searchDictionary })).toHaveFocus();
    expect(panel()).toBeNull();
    expect(beside()).toBeNull();
  });

  it("the focus going to the page closes the panel, and the menu where it lies over the page", async () => {
    for (const width of [90, 70]) {
      screenOf(width);
      const { unmount } = renderAt("/today");
      if (width === 70) fireEvent.click(openButton());
      openPanel("read");
      act(() => screen.getByText("back").focus());
      expect(panel()).toBeNull();
      expect(beside()).toBeNull();
      expect(screen.getByText("back")).toHaveFocus();
      expect(nav()).toHaveAttribute("data-open", String(width === 90));
      unmount();
    }
  });

  it("Back with the focus in the panel gives it to the place, not to the body", () => {
    for (const width of [90, 70]) {
      screenOf(width);
      const { unmount } = renderAt("/today");
      press("on the page");
      openPanel("practice");
      act(() => rows()[3].focus());
      press("back");
      expect(panel()).toBeNull();
      expect(place("practice")).toHaveFocus();
      unmount();
    }
  });

  it("choosing a page by keyboard closes the panel, the focus on the place", async () => {
    const user = userEvent.setup();
    renderAt("/today");
    await user.click(place("you"));
    await user.tab();
    const to = document.activeElement.getAttribute("href");
    await user.keyboard("{Enter}");
    expect(screen.getByTestId("where")).toHaveTextContent(to);
    expect(panel()).toBeNull();
    expect(place("you")).toHaveFocus();
  });
});

// jsdom lays nothing out: the boxes are told by hand, the real ones were checked
// in a browser.
describe("SideMenu, the panel in a low window", () => {
  const list = () => panel().querySelector("ul");
  let at;
  beforeEach(() => {
    at = {};
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function () {
      const box = this.tagName === "UL" || this.classList.contains("side-list");
      const top = box ? 0 : (at[this.getAttribute("href") ?? this.dataset.place] ?? 60);
      const height = box ? 500 : 56;
      return { top, left: 0, width: 300, height, bottom: top + height, right: 300 };
    });
  });
  afterEach(() => vi.restoreAllMocks());

  it("opens with the marked page in sight, scrolled down only", () => {
    at["/settings"] = 660;
    renderAt("/settings");
    openPanel("you");
    expect(list().scrollTop).toBe(232);
    expect(list().scrollLeft).toBe(0);
    // A place without the page one is on starts at its top.
    openPanel("read");
    expect(list().scrollTop).toBe(0);
    openPanel("you");
    expect(list().scrollTop).toBe(232);
  });

  it("leaves the list alone once the learner has it", async () => {
    const user = userEvent.setup();
    at["/settings"] = 660;
    renderAt("/settings");
    openPanel("you");
    list().scrollTop = 40;
    await user.click(glass());
    expect(panel()).not.toBeNull();
    expect(list().scrollTop).toBe(40);
  });

  it("scrolls inside itself, down to its last row", async () => {
    const user = userEvent.setup();
    renderAt("/today");
    openPanel("practice");
    // The panel ends where the menu ends (its max-height, below); only the list
    // in it gives way, and every row is in that list.
    expect(list()).toHaveClass("min-h-0", "overflow-y-auto", "overflow-x-hidden");
    expect(list().parentElement).toHaveClass("min-h-0", "flex-col");
    for (const row of rows()) expect(list()).toContainElement(row);
    act(() => place("practice").focus());
    for (let i = 0; i < rows().length; i++) await user.tab();
    expect(rows().at(-1)).toHaveFocus();
  });

  it("a place that was scrolled out of the menu comes into sight with the focus", async () => {
    const user = userEvent.setup();
    renderAt("/today");
    openPanel("you");
    at.you = 660;
    await user.keyboard("{Escape}");
    expect(place("you")).toHaveFocus();
    expect(nav().querySelector(".side-list").scrollTop).toBe(232);
  });
});

describe("SideMenu, closing and opening", () => {
  it("closes to a strip of the five icons, and the device remembers it", async () => {
    const user = userEvent.setup();
    const { unmount } = renderAt("/practice");
    await user.click(closeButton());
    expect(nav()).toHaveAttribute("data-open", "false");
    expect(root).not.toHaveAttribute("data-menu-side");
    expect(localStorage.getItem("menu-side")).toBe("closed");
    for (const key of ["today", "practice", "read", "ask", "you"]) expect(reachable(place(key))).toBe(true);
    expect(within(nav()).getByRole("link", { name: "Lingaru" })).toHaveAttribute("href", "/");
    // What the strip does not show cannot be reached.
    expect(reachable(glass())).toBe(false);
    expect(closeButton()).toBeNull();
    // The search stays, as an icon with a name of its own.
    expect(button(words.search).querySelector("svg")).not.toBeNull();
    expect(button(words.search)).toHaveAttribute("aria-label", words.search);
    expect(openButton()).toHaveAttribute("aria-expanded", "false");
    unmount();
    renderAt("/practice");
    expect(nav()).toHaveAttribute("data-open", "false");
    await user.click(openButton());
    expect(localStorage.getItem("menu-side")).toBe("open");
    expect(root).toHaveAttribute("data-menu-side", "open");
  });

  it("the focus goes from one button to the other", async () => {
    const user = userEvent.setup();
    renderAt("/today");
    closeButton().focus();
    await user.keyboard("{Enter}");
    expect(openButton()).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(closeButton()).toHaveFocus();
  });

  it("the panel and the page move only while it opens or closes, never on load or on a resize", async () => {
    vi.useFakeTimers();
    try {
      const resize = screenOf(90);
      renderAt("/today");
      expect(root).not.toHaveAttribute("data-menu-moving");
      fireEvent.click(closeButton());
      expect(root).toHaveAttribute("data-menu-moving");
      act(() => vi.advanceTimersByTime(400));
      expect(root).not.toHaveAttribute("data-menu-moving");
      fireEvent.click(openButton());
      act(() => vi.advanceTimersByTime(400));
      resize(70);
      expect(root).not.toHaveAttribute("data-menu-moving");
    } finally {
      vi.useRealTimers();
    }
  });

  it("the name of an icon appears on hover and on keyboard focus, and Escape sends it away", async () => {
    const user = userEvent.setup();
    localStorage.setItem("menu-side", "closed");
    renderAt("/today");
    const tip = () => document.querySelector("[data-menu-tip]");
    expect(tip()).toBeNull();
    await user.hover(place("read"));
    expect(tip()).toHaveTextContent(en.shell.places.read);
    // The link already has the name.
    expect(tip()).toHaveAttribute("aria-hidden", "true");
    await user.keyboard("{Escape}");
    expect(tip()).toBeNull();
    // By keyboard (user-event's Tab does not know inert, so by hand here).
    const matches = Element.prototype.matches;
    vi.spyOn(Element.prototype, "matches").mockImplementation(function (selector) {
      return selector === ":focus-visible" ? this === document.activeElement : matches.call(this, selector);
    });
    act(() => place("today").focus());
    expect(tip()).toHaveTextContent(en.shell.places.today);
    act(() => openButton().focus());
    expect(tip()).toHaveTextContent(words.open);
    act(() => screen.getByText("on the page").focus());
    expect(tip()).toBeNull();
    vi.restoreAllMocks();
  });

  it("an open menu shows no such names", async () => {
    const user = userEvent.setup();
    renderAt("/today");
    await user.hover(place("read"));
    expect(document.querySelector("[data-menu-tip]")).toBeNull();
  });
});

// jsdom lays nothing out, so the boxes and the moves here are told by hand;
// the real ones were checked in a browser.
describe("SideMenu's names, in place", () => {
  const tip = () => document.querySelector("[data-menu-tip]");
  let box;
  let moves;
  beforeEach(() => {
    localStorage.setItem("menu-side", "closed");
    box = { top: 100, right: 287 };
    moves = [];
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function () {
      if (this.classList.contains("side-list")) return { top: 0, left: 0, width: 72, height: 300, bottom: 300, right: 95 };
      return { ...box, left: 20, width: 48, height: 40, bottom: box.top + 40 };
    });
    Element.prototype.getAnimations = () => moves;
    const matches = Element.prototype.matches;
    vi.spyOn(Element.prototype, "matches").mockImplementation(function (selector) {
      return selector === ":focus-visible" ? this === document.activeElement : matches.call(this, selector);
    });
  });
  afterEach(() => {
    delete Element.prototype.getAnimations;
    vi.restoreAllMocks();
  });
  // The panel on its way: the box is the old one until it ends.
  function move() {
    let end;
    moves = [{ transitionProperty: "width", finished: new Promise((done) => { end = done; }) }];
    return async (then) => {
      box = then;
      moves = [];
      await act(async () => end());
    };
  }

  it("after closing by keyboard, the name waits for the panel and stands beside the icon", async () => {
    screenOf(70);
    renderAt("/practice");
    fireEvent.click(openButton());
    act(() => place("practice").focus());
    const ends = move();
    fireEvent.keyDown(document.activeElement, { key: "Escape" });
    expect(place("practice")).toHaveFocus();
    expect(tip()).toBeNull();
    await ends({ top: 305, right: 95 });
    expect(tip()).toHaveStyle({ left: "95px", top: "325px" });
  });

  it("an icon that was under the pointer in the open panel is measured again in the strip", async () => {
    screenOf(70);
    renderAt("/practice");
    fireEvent.click(openButton());
    fireEvent.pointerEnter(place("read"));
    const ends = move();
    fireEvent.click(closeButton());
    expect(tip()).toBeNull();
    await ends({ top: 205, right: 95 });
    expect(tip()).toHaveStyle({ left: "95px", top: "225px" });
  });

  it("a colour that changes under the pointer keeps no name waiting", () => {
    renderAt("/today");
    moves = [{ transitionProperty: "color", finished: new Promise(() => {}) }];
    fireEvent.pointerEnter(place("read"));
    expect(tip()).toHaveTextContent(en.shell.places.read);
  });

  it("scrolling the strip takes away the name under the pointer, not that of the button below it", () => {
    renderAt("/today");
    const strip = nav().querySelector(".side-list");
    fireEvent.pointerEnter(place("read"));
    expect(tip()).not.toBeNull();
    fireEvent.scroll(strip);
    expect(tip()).toBeNull();
    fireEvent.pointerEnter(openButton());
    fireEvent.scroll(strip);
    expect(tip()).toHaveTextContent(words.open);
  });

  it("the name of the icon in focus goes with it while the strip scrolls, and goes away with it", () => {
    renderAt("/today");
    const strip = nav().querySelector(".side-list");
    act(() => place("ask").focus());
    expect(tip()).toHaveStyle({ top: "120px" });
    box = { top: 40, right: 95 };
    fireEvent.scroll(strip);
    expect(tip()).toHaveStyle({ top: "60px", left: "95px" });
    box = { top: 310, right: 95 };
    fireEvent.scroll(strip);
    expect(tip()).toBeNull();
  });
});

describe("SideMenu, the focus when the page changes", () => {
  it("stays where it is when it is elsewhere", () => {
    renderAt("/read");
    press("on the page");
    for (const el of [screen.getByText("back"), place("today")]) {
      act(() => el.focus());
      press("back");
      expect(el).toHaveFocus();
      press("forward");
      expect(el).toHaveFocus();
    }
  });
});

describe("SideMenu over the page (between 64rem and 80rem)", () => {
  beforeEach(() => screenOf(70));

  it("starts as the strip whatever the device remembers, and opens over the page without taking its room", async () => {
    const user = userEvent.setup();
    renderAt("/practice");
    expect(nav()).toHaveAttribute("data-open", "false");
    expect(beside()).toBeNull();
    await user.click(openButton());
    expect(nav()).toHaveAttribute("data-open", "true");
    expect(nav()).toHaveAttribute("data-over", "true");
    expect(root).not.toHaveAttribute("data-menu-side");
    // Opened for a moment: what the device remembers is for the wide screen.
    expect(localStorage.getItem("menu-side")).toBeNull();
    expect(closeButton()).toHaveFocus();
  });

  it("closes on Escape, the focus on the button that opens", async () => {
    const user = userEvent.setup();
    renderAt("/practice");
    await user.click(openButton());
    await user.tab();
    await user.keyboard("{Escape}");
    expect(nav()).toHaveAttribute("data-open", "false");
    // The place's own icon is still there, so the focus stays on it.
    expect(nav().contains(document.activeElement)).toBe(true);
    expect(reachable(document.activeElement)).toBe(true);
    await user.click(openButton());
    await user.keyboard("{Escape}");
    expect(openButton()).toHaveFocus();
  });

  it("closes on a click beside it, which presses nothing on the page and keeps the focus", async () => {
    const user = userEvent.setup();
    renderAt("/practice");
    await user.click(openButton());
    await clickBeside(user);
    expect(nav()).toHaveAttribute("data-open", "false");
    expect(beside()).toBeNull();
    expect(openButton()).toHaveFocus();
  });

  it("closes after a choice: a page, a place, the page one is on, the search", async () => {
    const user = userEvent.setup();
    renderAt("/you");
    await user.click(openButton());
    openPanel("you");
    await user.click(pageAt("/my-notes"));
    expect(screen.getByTestId("where")).toHaveTextContent("/my-notes");
    expect(nav()).toHaveAttribute("data-open", "false");
    expect(place("you")).toHaveFocus();
    await user.click(openButton());
    await user.click(place("today"));
    expect(nav()).toHaveAttribute("data-open", "false");
    await user.click(openButton());
    await user.click(place("today"));
    expect(nav()).toHaveAttribute("data-open", "false");
    await user.click(openButton());
    await user.click(button(words.search));
    expect(screen.getByRole("dialog", { name: en.shell.searchDictionary })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(nav()).toHaveAttribute("data-open", "false");
    // The search is in the strip too, so the focus stays on it.
    expect(button(words.search)).toHaveFocus();
  });

  it("opening a place's panel is not a choice", async () => {
    const user = userEvent.setup();
    renderAt("/today");
    await user.click(openButton());
    await user.click(place("read"));
    expect(nav()).toHaveAttribute("data-open", "true");
    expect(panel()).not.toBeNull();
  });

  it("closes when the focus leaves it, so nothing focused is ever under it", async () => {
    const user = userEvent.setup();
    renderAt("/today");
    await user.click(openButton());
    glass().focus();
    await user.tab();
    expect(nav().contains(document.activeElement)).toBe(false);
    expect(document.activeElement).not.toBe(document.body);
    expect(nav()).toHaveAttribute("data-open", "false");
  });

  it("closes when the page changes by itself", async () => {
    const user = userEvent.setup();
    renderAt("/today");
    await user.click(openButton());
    fireEvent.click(screen.getByText("on the page"));
    expect(screen.getByTestId("where")).toHaveTextContent("/ask");
    expect(nav()).toHaveAttribute("data-open", "false");
  });

  it("Back closes it, and Forward does not open it again", () => {
    renderAt("/today");
    press("on the page");
    fireEvent.click(openButton());
    expect(nav()).toHaveAttribute("data-open", "true");
    press("back");
    expect(nav()).toHaveAttribute("data-open", "false");
    press("forward");
    expect(screen.getByTestId("where")).toHaveTextContent("/ask");
    expect(nav()).toHaveAttribute("data-open", "false");
    expect(document.querySelector("[data-menu-beside]")).toBeNull();
  });

  it("open over the page, then a wide window and a narrow one again: the strip", () => {
    const resize = screenOf(70);
    renderAt("/today");
    fireEvent.click(openButton());
    resize(90);
    fireEvent.click(closeButton());
    resize(70);
    expect(nav()).toHaveAttribute("data-open", "false");
  });

  it("choosing an exercise ends the move, so its page takes the whole width at once", async () => {
    const user = userEvent.setup();
    renderAt("/practice");
    await user.click(openButton());
    expect(root).toHaveAttribute("data-menu-moving");
    openPanel("practice");
    await user.click(pageAt(FOCUS_PAGE));
    expect(root).toHaveAttribute("data-chrome", "focus");
    expect(root).not.toHaveAttribute("data-menu-moving");
  });

  it("widening the window gives back what the device remembers; narrowing it, the strip", () => {
    const resize = screenOf(70);
    renderAt("/today");
    resize(90);
    expect(nav()).toHaveAttribute("data-open", "true");
    expect(nav()).toHaveAttribute("data-over", "false");
    expect(root).toHaveAttribute("data-menu-side", "open");
    resize(70);
    expect(nav()).toHaveAttribute("data-open", "false");
    expect(root).not.toHaveAttribute("data-menu-side");
  });
});

describe("SideMenu's light", () => {
  it("lies in the row of the chosen place, so it follows whatever moves the row", () => {
    const { unmount } = renderAt("/practice/quiz/random");
    expect(light().parentElement).toContainElement(place("practice"));
    expect(light()).toHaveAttribute("aria-hidden", "true");
    unmount();
    renderAt("/dictionary");
    expect(light()).toBeNull();
  });

  it("is the white light, and what lies on it takes the light's own label, the icon too", () => {
    renderAt("/practice");
    expect(light()).toHaveClass("side-light");
    expect(light()).not.toHaveClass("menu-indicator");
    expect(place("practice")).toHaveClass("text-(--menu-light-label)");
    expect(place("practice").className).not.toMatch(/hover:/);
    // The icon draws in the row's colour.
    expect(place("practice").querySelector("svg")).toHaveAttribute("stroke", "currentColor");
    expect(place("practice").querySelector('[class*="text-accent"]')).toBeNull();
    const css = readFileSync("src/index.css", "utf8");
    const rule = css.slice(css.indexOf(".side-light {"), css.indexOf("}", css.indexOf(".side-light {")));
    expect(rule).toMatch(/background: var\(--menu-light\);/);
    expect(rule).toMatch(/box-shadow: var\(--menu-light-shadow\);/);
  });

  it("lies in the row of the open panel's place, and goes back to the current one", () => {
    renderAt("/practice");
    openPanel("read");
    expect(nav().querySelectorAll("[data-menu-indicator]")).toHaveLength(1);
    expect(light().parentElement).toContainElement(place("read"));
    expect(place("read")).toHaveClass("text-(--menu-light-label)");
    expect(place("read")).not.toHaveAttribute("aria-current");
    // The current place is still marked, without the light.
    expect(place("practice")).toHaveAttribute("aria-current", "page");
    expect(place("practice")).toHaveClass("text-(--menu-label-on)");
    fireEvent.click(place("read"));
    expect(light().parentElement).toContainElement(place("practice"));
  });

  // jsdom lays nothing out: a place's row reports a box by its order.
  const TOPS = { today: 80, practice: 126, read: 172, ask: 218, you: 264 };
  function layOut() {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function () {
      const top = TOPS[this.querySelector?.("[data-place]")?.dataset.place] ?? 0;
      return { top, left: 0, width: 242, height: 44, bottom: top + 44, right: 242 };
    });
    Element.prototype.animate = vi.fn();
  }
  afterEach(() => vi.restoreAllMocks());

  it("slides from the old place to the new one, and appears in place on the first showing", async () => {
    layOut();
    const user = userEvent.setup();
    renderAt("/today");
    expect(Element.prototype.animate).not.toHaveBeenCalled();
    await user.click(place("ask"));
    expect(Element.prototype.animate).toHaveBeenCalledTimes(1);
    expect(Element.prototype.animate.mock.contexts[0]).toBe(light());
    expect(Element.prototype.animate.mock.calls[0][0][0]).toEqual({ transform: "translateY(-138px)" });
    // The panel closes: back to the current place.
    await user.click(place("ask"));
    expect(Element.prototype.animate).toHaveBeenCalledTimes(2);
    expect(Element.prototype.animate.mock.calls[1][0][0]).toEqual({ transform: "translateY(138px)" });
  });

  it("moves in place under reduced motion", async () => {
    screenOf(90, { reduce: true });
    layOut();
    const user = userEvent.setup();
    renderAt("/today");
    await user.click(place("you"));
    expect(light().parentElement).toContainElement(place("you"));
    expect(Element.prototype.animate).not.toHaveBeenCalled();
  });
});

describe("SideMenu, the rest", () => {
  it("on a low window the list begins with the current place in sight, scrolled down only", () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function () {
      const bottom = this.classList.contains("side-list") ? 500 : this.dataset.place === "you" ? 700 : 60;
      const top = this.classList.contains("side-list") ? 0 : bottom - 40;
      return { top, left: 0, width: 200, height: bottom - top, bottom, right: 200 };
    });
    const { unmount } = renderAt("/settings");
    expect(nav().querySelector(".side-list").scrollTop).toBe(216);
    unmount();
    localStorage.setItem("menu-side", "closed");
    renderAt("/settings");
    expect(nav().querySelector(".side-list").scrollTop).toBe(216);
    vi.restoreAllMocks();
  });

  describe("the list after later navigation", () => {
    // The place's row lies `at` pixels down in a list 500 high.
    let at;
    let hovered;
    const strip = () => nav().querySelector(".side-list");
    beforeEach(() => {
      at = {};
      hovered = false;
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function () {
        const top = this.classList.contains("side-list") ? 0 : (at[this.dataset.place] ?? 60);
        const height = this.classList.contains("side-list") ? 500 : 40;
        return { top, left: 0, width: 200, height, bottom: top + height, right: 200 };
      });
      const matches = Element.prototype.matches;
      vi.spyOn(Element.prototype, "matches").mockImplementation(function (selector) {
        if (selector === ":hover") return hovered;
        return selector === ":focus-visible" ? this === document.activeElement : matches.call(this, selector);
      });
    });
    afterEach(() => {
      delete Element.prototype.getAnimations;
      vi.restoreAllMocks();
    });

    it("shows the current place when it is out of sight, below or above", () => {
      at.ask = 660;
      renderAt("/today");
      press("on the page");
      expect(strip().scrollTop).toBe(216);
      at.today = -100;
      press("back");
      expect(strip().scrollTop).toBe(100);
    });

    it("leaves a list alone that shows it", () => {
      at.ask = 440;
      renderAt("/today");
      strip().scrollTop = 30;
      press("on the page");
      expect(strip().scrollTop).toBe(30);
    });

    it("leaves it alone while the learner is using it, by pointer or by keyboard", () => {
      at.ask = 660;
      renderAt("/today");
      hovered = true;
      press("on the page");
      expect(strip().scrollTop).toBe(0);
      press("back");
      hovered = false;
      act(() => place("read").focus());
      press("on the page");
      expect(strip().scrollTop).toBe(0);
    });

    it("measures once the menu is still", async () => {
      renderAt("/today");
      let end;
      Element.prototype.getAnimations = () => [
        { transitionProperty: "min-height", finished: new Promise((done) => { end = done; }) },
      ];
      at.ask = 300;
      press("on the page");
      at.ask = 660;
      expect(strip().scrollTop).toBe(0);
      await act(async () => end());
      expect(strip().scrollTop).toBe(216);
    });
  });

  it("steps aside on a page in focus and comes back as it was, without the panel", () => {
    renderAt("/practice");
    openPanel("you");
    press("to the exercise");
    expect(screen.queryByRole("navigation", { name: en.layout.mainNav })).toBeNull();
    press("back");
    expect(nav()).toHaveAttribute("data-open", "true");
    expect(panel()).toBeNull();
  });

  it("a panel opened while an exercise loads does not come back when the exercise loads some more", async () => {
    // Until its code is there an exercise has the whole shell around it. When it
    // waits again the shell is back, on the same page all the time.
    const parts = [0, 1].map(() => {
      let done;
      const wait = new Promise((resolve) => (done = resolve));
      return { wait, done };
    });
    function Exercise() {
      const [part, setPart] = useState(0);
      use(parts[part].wait);
      return <button type="button" onClick={() => setPart(1)}>part {part}</button>;
    }
    const Page = lazy(() => parts[0].wait.then(() => ({ default: Exercise })));
    render(
      <MemoryRouter initialEntries={["/practice/dictation"]}>
        <Routes>
          <Route element={<Layout />}>
            <Route path="*" element={<Surface sky focus><Page /></Surface>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    openPanel("read");
    expect(panel()).not.toBeNull();
    await act(async () => parts[0].done());
    expect(screen.queryByRole("navigation", { name: en.layout.mainNav })).toBeNull();
    await act(async () => press("part 0"));
    expect(nav()).toBeInTheDocument();
    expect(panel()).toBeNull();
    expect(beside()).toBeNull();
  });

  it("the page's room and the panel move with the same time and curve, only while data-menu-moving is on", () => {
    const css = readFileSync("src/index.css", "utf8");
    const rule = (selector) => {
      const at = css.indexOf(`${selector} {`);
      return at === -1 ? "" : css.slice(at, css.indexOf("}", at));
    };
    const time = /var\(--menu-move\)/;
    expect(rule(":root[data-menu-moving] #main-content")).toMatch(/transition: padding-left /);
    expect(rule(":root[data-menu-moving] #main-content")).toMatch(time);
    expect(rule(":root[data-menu-moving] .side-menu")).toMatch(/transition: width /);
    expect(rule(":root[data-menu-moving] .side-menu")).toMatch(time);
    // The panel beside it goes along.
    expect(rule(":root[data-menu-moving] .side-panel")).toMatch(/transition: left /);
    expect(rule(":root[data-menu-moving] .side-panel")).toMatch(time);
  });

  it("the panel stands 0.875rem beside the menu in both states, and ends where the menu ends", () => {
    const css = readFileSync("src/index.css", "utf8");
    const from = css.indexOf("\n.side-panel {");
    const rule = css.slice(from, css.indexOf("\n}", from));
    expect(rule).toMatch(/top: 0\.875rem;/);
    expect(rule).toMatch(/width: 20\.5rem;/);
    expect(rule).toMatch(/border-radius: 1\.75rem;/);
    expect(rule).toMatch(/left: calc\(0\.875rem \+ 4\.5rem \+ 0\.875rem\);/);
    expect(rule).toMatch(/\[data-open="true"\] > & \{\s*left: calc\(0\.875rem \+ 16\.5rem \+ 0\.875rem\);/);
    expect(rule).toMatch(/max-height: calc\(100dvh - 1\.75rem - env\(safe-area-inset-bottom\)\);/);
  });

  it("the panel has the solid fill behind its glass, and is all solid in both fallbacks", () => {
    const css = readFileSync("src/index.css", "utf8");
    expect(css).toMatch(/var\(--menu-solid\) var\(--menu-panel-backing\), transparent/);
    expect(css.match(/--menu-panel-backing: 100%;/g)).toHaveLength(2);
  });

  it("over the page it is solid where there is no blur, never half clear", () => {
    const css = readFileSync("src/index.css", "utf8");
    expect(css).toMatch(/var\(--menu-solid\) var\(--menu-backing, 82%\)/);
    expect(css.match(/--menu-backing: 100%;/g)).toHaveLength(2);
  });

  it("has its words in both languages, French with tu", () => {
    expect(en.shell.side).toEqual({
      open: "Open the menu", close: "Close the menu", search: "Search a word",
      pageCount_one: "{{count}} page", pageCount_other: "{{count}} pages",
      overview: "Overview", overviewOf: "{{place}}: overview",
    });
    expect(fr.shell.side).toEqual({
      open: "Ouvrir le menu", close: "Fermer le menu", search: "Chercher un mot",
      pageCount_one: "{{count}} page", pageCount_other: "{{count}} pages",
      overview: "Vue d'ensemble", overviewOf: "{{place}} : vue d'ensemble",
    });
  });
});
