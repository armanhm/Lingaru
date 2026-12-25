import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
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
  return (
    <>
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
const place = (key) => within(nav()).getByRole("link", { name: en.shell.places[key] });
const listButton = (key) => within(nav()).getByRole("button", { name: words.pages.replace("{{place}}", en.shell.places[key]) });
const list = (key) => document.getElementById(listButton(key).getAttribute("aria-controls"));
const pages = (key) => within(list(key)).getAllByRole("link");
const light = () => nav().querySelector("[data-menu-indicator]");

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
  it("starts open: one landmark with the wordmark, the language, the five places and the search", () => {
    renderAt("/today");
    expect(screen.getAllByRole("navigation")).toHaveLength(1);
    expect(nav()).toHaveClass("glass-menu", "fixed", "z-40");
    expect(nav()).toHaveAttribute("data-position", "left");
    expect(nav()).toHaveAttribute("data-open", "true");
    expect(root).toHaveAttribute("data-menu-side", "open");
    expect(within(nav()).getByRole("link", { name: "Lingaru" })).toHaveAttribute("href", "/");
    const five = ["today", "practice", "read", "ask", "you"].map(place);
    expect(five.map((a) => a.getAttribute("href"))).toEqual(["/today", "/practice", "/read", "/ask", "/you"]);
    for (const a of five) expect(a.querySelector("svg")).not.toBeNull();
    expect(button(en.shell.searchDictionary)).not.toBeNull();
    expect(closeButton()).toHaveAttribute("aria-expanded", "true");
    expect(openButton()).toBeNull();
    expect(nav().textContent).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it("lists under each place the pages of its own page, for this learner", () => {
    const learners = [
      { mode: "general", target_language: "fr" },
      { mode: "exam", target_language: "fr", tcf_target_nclc: 7 },
      { mode: "general", target_language: "en" },
    ];
    for (const learner of learners) {
      authValue.user = { username: "ada", preferences: { menu_position: "left" }, ...learner };
      const { unmount } = renderAt("/today");
      for (const key of ["practice", "read", "ask", "you"]) {
        const expected = hubPagesForUser(key, authValue.user);
        expect(pages(key).map((a) => a.getAttribute("href"))).toEqual(expected.map((it) => it.to));
        expect(pages(key).map((a) => a.textContent)).toEqual(expected.map((it) => text(it.labelKey)));
      }
      expect(within(nav()).queryByText(en.nav.logout)).toBeNull();
      unmount();
    }
  });

  it("the place one is in is open to begin with; a button beside each name opens and closes its list", async () => {
    const user = userEvent.setup();
    renderAt("/news/3");
    expect(listButton("read")).toHaveAttribute("aria-expanded", "true");
    expect(reachable(pages("read")[0])).toBe(true);
    for (const key of ["practice", "ask", "you"]) {
      expect(listButton(key)).toHaveAttribute("aria-expanded", "false");
      expect(reachable(pages(key)[0])).toBe(false);
    }
    await user.click(listButton("you"));
    expect(reachable(pages("you")[0])).toBe(true);
    // The button opens the list and goes nowhere.
    expect(screen.getByTestId("where")).toHaveTextContent("/news/3");
    await user.click(listButton("read"));
    expect(reachable(pages("read")[0])).toBe(false);
    // Today has no pages, so no button.
    expect(within(nav()).queryByRole("button", { name: words.pages.replace("{{place}}", en.shell.places.today) })).toBeNull();
  });

  it("going to a place opens its list, and lets go the one that opened by itself", async () => {
    const user = userEvent.setup();
    renderAt("/practice");
    await user.click(listButton("you"));
    await user.click(place("ask"));
    expect(screen.getByTestId("where")).toHaveTextContent("/ask");
    expect(listButton("ask")).toHaveAttribute("aria-expanded", "true");
    expect(listButton("practice")).toHaveAttribute("aria-expanded", "false");
    // Opened by hand: it stays.
    expect(listButton("you")).toHaveAttribute("aria-expanded", "true");
    // Closed by hand, it is open again on the next visit.
    await user.click(listButton("ask"));
    await user.click(place("practice"));
    await user.click(place("ask"));
    expect(listButton("ask")).toHaveAttribute("aria-expanded", "true");
  });

  it("marks the page one is on, and its place", () => {
    const { unmount } = renderAt("/progress/mistakes");
    const marked = [...nav().querySelectorAll('[aria-current="page"]')];
    expect(marked.map((a) => a.getAttribute("href"))).toEqual(["/progress/mistakes"]);
    expect(marked[0]).toHaveClass("text-(--menu-label-on)", "bg-(--item-chosen)");
    // The pointer never takes the chosen page's colour away.
    expect(marked[0].className).not.toMatch(/hover:bg/);
    expect(place("you")).toHaveAttribute("aria-current", "true");
    expect(place("you")).toHaveClass("text-(--menu-label-on)");
    unmount();
    renderAt("/practice");
    expect([...nav().querySelectorAll("[aria-current]")]).toEqual([place("practice")]);
    expect(place("practice")).toHaveAttribute("aria-current", "page");
  });

  it("a page deeper than those listed marks the listed one without calling it the page itself", () => {
    renderAt("/news/3");
    expect(nav().querySelector('[aria-current="page"]')).toBeNull();
    expect(pages("read").find((a) => a.getAttribute("href") === "/news")).toHaveAttribute("aria-current", "true");
  });

  it("the row at the bottom opens the same search as the round button", async () => {
    const user = userEvent.setup();
    renderAt("/today");
    await user.click(button(en.shell.searchDictionary));
    expect(screen.getAllByRole("dialog", { name: en.shell.searchDictionary })).toHaveLength(1);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button(en.shell.searchDictionary)).toHaveFocus();
  });

  it("long names wrap: nothing in the menu is cut or kept on one line", () => {
    renderAt("/you");
    for (const el of nav().querySelectorAll("a span, button span")) {
      expect(el.className).not.toMatch(/truncate|whitespace-nowrap|line-clamp/);
    }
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
    expect(reachable(pages("practice")[0])).toBe(false);
    expect(reachable(listButton("practice"))).toBe(false);
    expect(button(en.shell.searchDictionary)).toBeNull();
    expect(closeButton()).toBeNull();
    expect(openButton()).toHaveAttribute("aria-expanded", "false");
    unmount();
    renderAt("/practice");
    expect(nav()).toHaveAttribute("data-open", "false");
    await user.click(openButton());
    expect(localStorage.getItem("menu-side")).toBe("open");
    expect(root).toHaveAttribute("data-menu-side", "open");
    // The lists are as they were left.
    expect(reachable(pages("practice")[0])).toBe(true);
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
    act(() => pages("practice")[0].focus());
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

describe("SideMenu, the focus when a list folds", () => {
  it("goes to the place when Back folds the list it was in", () => {
    renderAt("/read");
    fireEvent.click(place("you"));
    const settings = pages("you").find((a) => a.getAttribute("href") === "/settings");
    act(() => settings.focus());
    press("back");
    expect(screen.getByTestId("where")).toHaveTextContent("/read");
    expect(reachable(settings)).toBe(false);
    expect(place("you")).toHaveFocus();
  });

  it("stays where it is when it is elsewhere", () => {
    renderAt("/read");
    fireEvent.click(place("you"));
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
  const beside = () => document.querySelector("[data-menu-beside]");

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
    await user.click(beside());
    expect(nav()).toHaveAttribute("data-open", "false");
    expect(beside()).toBeNull();
    expect(openButton()).toHaveFocus();
  });

  it("closes after a choice: a page, a place, the page one is on, the search", async () => {
    const user = userEvent.setup();
    renderAt("/you");
    await user.click(openButton());
    await user.click(pages("you").find((a) => a.getAttribute("href") === "/my-notes"));
    expect(screen.getByTestId("where")).toHaveTextContent("/my-notes");
    expect(nav()).toHaveAttribute("data-open", "false");
    expect(place("you")).toHaveFocus();
    await user.click(openButton());
    await user.click(place("read"));
    expect(nav()).toHaveAttribute("data-open", "false");
    await user.click(openButton());
    await user.click(place("read"));
    expect(nav()).toHaveAttribute("data-open", "false");
    await user.click(openButton());
    await user.click(button(en.shell.searchDictionary));
    expect(screen.getByRole("dialog", { name: en.shell.searchDictionary })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(nav()).toHaveAttribute("data-open", "false");
    expect(openButton()).toHaveFocus();
  });

  it("opening a place's list is not a choice", async () => {
    const user = userEvent.setup();
    renderAt("/today");
    await user.click(openButton());
    await user.click(listButton("read"));
    expect(nav()).toHaveAttribute("data-open", "true");
  });

  it("closes when the focus leaves it, so nothing focused is ever under it", async () => {
    const user = userEvent.setup();
    renderAt("/today");
    await user.click(openButton());
    button(en.shell.searchDictionary).focus();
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
    await user.click(pages("practice").find((a) => a.getAttribute("href") === FOCUS_PAGE));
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

  // jsdom lays nothing out: a place's row reports a box by its order.
  const TOPS = { "/today": 80, "/practice": 126, "/read": 172, "/ask": 218, "/you": 264 };
  function layOut() {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function () {
      const top = TOPS[this.querySelector?.("a[data-place]")?.getAttribute("href")] ?? 0;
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
  it("on a low window the list begins with the current page in sight, scrolled down only", () => {
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function () {
      const bottom = this.classList.contains("side-list") ? 500 : this.getAttribute("href") === "/settings" ? 700 : 60;
      const top = this.classList.contains("side-list") ? 0 : bottom - 40;
      return { top, left: 0, width: 200, height: bottom - top, bottom, right: 200 };
    });
    const { unmount } = renderAt("/settings");
    expect(nav().querySelector(".side-list").scrollTop).toBe(216);
    unmount();
    // The strip shows the places only, so the page under the fold does not count.
    localStorage.setItem("menu-side", "closed");
    renderAt("/settings");
    expect(nav().querySelector(".side-list").scrollTop).toBe(0);
    vi.restoreAllMocks();
  });

  describe("the list after later navigation", () => {
    // The place's row and the page's lie `at` pixels down in a list 500 high.
    let at;
    let hovered;
    const strip = () => nav().querySelector(".side-list");
    beforeEach(() => {
      at = {};
      hovered = false;
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function () {
        const top = this.classList.contains("side-list") ? 0 : (at[this.getAttribute("href")] ?? 60);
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

    it("shows the current page when it is out of sight, below or above", () => {
      at["/ask"] = 660;
      renderAt("/today");
      press("on the page");
      expect(strip().scrollTop).toBe(216);
      at["/today"] = -100;
      press("back");
      expect(strip().scrollTop).toBe(100);
    });

    it("leaves a list alone that shows it", () => {
      at["/ask"] = 440;
      renderAt("/today");
      strip().scrollTop = 30;
      press("on the page");
      expect(strip().scrollTop).toBe(30);
    });

    it("leaves it alone while the learner is using it, by pointer or by keyboard", () => {
      at["/ask"] = 660;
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

    it("measures once the lists have folded", async () => {
      renderAt("/today");
      let end;
      Element.prototype.getAnimations = () => [
        { transitionProperty: "grid-template-rows", finished: new Promise((done) => { end = done; }) },
      ];
      at["/ask"] = 300;
      press("on the page");
      at["/ask"] = 660;
      expect(strip().scrollTop).toBe(0);
      await act(async () => end());
      expect(strip().scrollTop).toBe(216);
    });
  });

  it("steps aside on a page in focus and comes back as it was", () => {
    renderAt("/practice");
    // Both lists the other way round from how they are by themselves.
    fireEvent.click(listButton("practice"));
    fireEvent.click(listButton("you"));
    press("to the exercise");
    expect(screen.queryByRole("navigation", { name: en.layout.mainNav })).toBeNull();
    press("back");
    expect(nav()).toHaveAttribute("data-open", "true");
    expect(listButton("practice")).toHaveAttribute("aria-expanded", "false");
    expect(listButton("you")).toHaveAttribute("aria-expanded", "true");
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
  });

  it("over the page it is solid where there is no blur, never half clear", () => {
    const css = readFileSync("src/index.css", "utf8");
    expect(css).toMatch(/var\(--menu-solid\) var\(--menu-backing, 82%\)/);
    expect(css.match(/--menu-backing: 100%;/g)).toHaveLength(2);
  });

  it("has its words in both languages, French with tu", () => {
    expect(en.shell.side).toEqual({ open: "Open the menu", close: "Close the menu", pages: "{{place}}: pages" });
    expect(fr.shell.side).toEqual({ open: "Ouvrir le menu", close: "Fermer le menu", pages: "{{place}} : pages" });
  });
});
