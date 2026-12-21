import { describe, it, expect, afterEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import en from "../../../locales/en.json";
import fr from "../../../locales/fr.json";
import { readFileSync } from "node:fs";
import GlassMenu from "../GlassMenu";

function renderAt(path, position) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <GlassMenu position={position} />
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

  it("is a floating bar at the bottom centre, in the menu's own glass", () => {
    renderAt("/today");
    const nav = screen.getByRole("navigation", { name: en.layout.mainNav });
    expect(nav).toHaveClass("glass-menu", "fixed", "rounded-full", "left-1/2", "-translate-x-1/2", "z-40");
    // Not the panels' glass: the menu stands apart from them.
    expect(nav).not.toHaveClass("glass");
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
      // The chosen label's colour; its pill is the sliding indicator.
      expect(current[0]).toHaveClass("text-(--menu-label-on)");
      unmount();
    }
  });

  it("marks no place on the dictionary page", () => {
    renderAt("/dictionary");
    expect(document.querySelector('[aria-current="page"]')).toBeNull();
  });

  it("keeps the keyboard focus ring of controls on glass", () => {
    renderAt("/today");
    for (const link of screen.getAllByRole("link")) {
      expect(link).toHaveClass("focus-visible:ring-2", "focus-visible:ring-accent", "focus-visible:ring-offset-2");
    }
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

// jsdom lays nothing out: each link reports a box by its place, the way the
// browser would measure it inside the bar.
const BOXES = {
  [en.shell.places.today]: { left: 6, width: 100 },
  [en.shell.places.practice]: { left: 108, width: 120 },
  [en.shell.places.read]: { left: 230, width: 90 },
  [en.shell.places.ask]: { left: 322, width: 80 },
  [en.shell.places.you]: { left: 404, width: 76 },
};
const boxOf = (el) => BOXES[el.getAttribute?.("aria-label")];
const PROPS = {
  offsetLeft: (el) => boxOf(el)?.left ?? 0,
  offsetWidth: (el) => boxOf(el)?.width ?? 0,
  offsetTop: (el) => (boxOf(el) ? 6 : 0),
  offsetHeight: (el) => (boxOf(el) ? 44 : 0),
};
const saved = Object.fromEntries(
  Object.keys(PROPS).map((k) => [k, Object.getOwnPropertyDescriptor(HTMLElement.prototype, k)]),
);
function layOut() {
  for (const [k, get] of Object.entries(PROPS)) {
    Object.defineProperty(HTMLElement.prototype, k, {
      configurable: true,
      get() {
        return get(this);
      },
    });
  }
}
function setReducedMotion(reduce) {
  window.matchMedia = (query) => ({
    matches: reduce && query.includes("prefers-reduced-motion"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
  });
}

describe("GlassMenu indicator", () => {
  afterEach(() => {
    for (const [k, d] of Object.entries(saved)) {
      if (d) Object.defineProperty(HTMLElement.prototype, k, d);
    }
    delete window.matchMedia;
  });

  const indicator = () => document.querySelector("[data-menu-indicator]");

  it("sits under the chosen place, its size measured from the link", () => {
    layOut();
    renderAt("/read");
    const ind = indicator();
    expect(ind).not.toBeNull();
    expect(ind).toHaveAttribute("aria-hidden", "true");
    expect(ind.style.left).toBe("230px");
    expect(ind.style.width).toBe("90px");
    expect(ind.style.top).toBe("6px");
    expect(ind.style.height).toBe("44px");
    // It appears in place on the first paint: no slide in from the side.
    expect(ind).toHaveAttribute("data-moving", "false");
  });

  it("follows the active route, sliding to the new place", () => {
    layOut();
    setReducedMotion(false);
    renderAt("/today");
    expect(indicator().style.left).toBe("6px");
    fireEvent.click(screen.getByRole("link", { name: en.shell.places.ask }));
    expect(screen.getByRole("link", { name: en.shell.places.ask })).toHaveAttribute("aria-current", "page");
    expect(indicator().style.left).toBe("322px");
    expect(indicator().style.width).toBe("80px");
    expect(indicator()).toHaveAttribute("data-moving", "true");
  });

  it("moves without sliding when the learner asks for reduced motion", () => {
    layOut();
    setReducedMotion(true);
    renderAt("/today");
    fireEvent.click(screen.getByRole("link", { name: en.shell.places.you }));
    expect(indicator().style.left).toBe("404px");
    expect(indicator()).toHaveAttribute("data-moving", "false");
  });

  it("measures again when the window resizes, without sliding", () => {
    layOut();
    setReducedMotion(false);
    renderAt("/practice");
    expect(indicator().style.width).toBe("120px");
    BOXES[en.shell.places.practice] = { left: 100, width: 140 };
    try {
      act(() => {
        window.dispatchEvent(new Event("resize"));
      });
      expect(indicator().style.left).toBe("100px");
      expect(indicator().style.width).toBe("140px");
      expect(indicator()).toHaveAttribute("data-moving", "false");
    } finally {
      BOXES[en.shell.places.practice] = { left: 108, width: 120 };
    }
  });

  it("measures again when a link changes size (ResizeObserver), without sliding", () => {
    layOut();
    setReducedMotion(false);
    const observers = [];
    window.ResizeObserver = class {
      constructor(cb) {
        this.cb = cb;
        this.targets = [];
        observers.push(this);
      }
      observe(el) {
        this.targets.push(el);
      }
      disconnect() {
        this.targets = [];
      }
    };
    try {
      renderAt("/read");
      expect(indicator().style.width).toBe("90px");
      // All five links are watched, so a longer label anywhere moves the light.
      expect(observers.at(-1).targets).toHaveLength(5);
      BOXES[en.shell.places.read] = { left: 240, width: 110 };
      act(() => {
        observers.at(-1).cb([]);
      });
      expect(indicator().style.left).toBe("240px");
      expect(indicator().style.width).toBe("110px");
      expect(indicator()).toHaveAttribute("data-moving", "false");
    } finally {
      BOXES[en.shell.places.read] = { left: 230, width: 90 };
      delete window.ResizeObserver;
    }
  });

  it("appears in place, without sliding, coming from a route with no place", () => {
    layOut();
    setReducedMotion(false);
    renderAt("/dictionary");
    expect(indicator()).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: en.shell.places.practice }));
    expect(indicator()).not.toBeNull();
    expect(indicator().style.left).toBe("108px");
    expect(indicator()).toHaveAttribute("data-moving", "false");
  });

  it("is absent where the route belongs to no place", () => {
    layOut();
    renderAt("/dictionary");
    expect(indicator()).toBeNull();
  });
});

// The rail on the left: the places stand in a column, so each link reports a
// box by its place down the rail.
const COLUMN = {
  [en.shell.places.today]: { top: 6, height: 60 },
  [en.shell.places.practice]: { top: 70, height: 60 },
  [en.shell.places.read]: { top: 134, height: 60 },
  [en.shell.places.ask]: { top: 198, height: 60 },
  [en.shell.places.you]: { top: 262, height: 60 },
};
function layOutColumn() {
  const of = (el) => COLUMN[el.getAttribute?.("aria-label")];
  const props = {
    offsetLeft: (el) => (of(el) ? 6 : 0),
    offsetWidth: (el) => (of(el) ? 84 : 0),
    offsetTop: (el) => of(el)?.top ?? 0,
    offsetHeight: (el) => of(el)?.height ?? 0,
  };
  for (const [k, get] of Object.entries(props)) {
    Object.defineProperty(HTMLElement.prototype, k, {
      configurable: true,
      get() {
        return get(this);
      },
    });
  }
}

describe("GlassMenu positions", () => {
  afterEach(() => {
    for (const [k, d] of Object.entries(saved)) {
      if (d) Object.defineProperty(HTMLElement.prototype, k, d);
    }
    delete window.matchMedia;
  });

  const nav = () => screen.getByRole("navigation", { name: en.layout.mainNav });
  const indicator = () => document.querySelector("[data-menu-indicator]");

  it("is at the bottom by default, a row", () => {
    renderAt("/today");
    expect(nav()).toHaveAttribute("data-position", "bottom");
    expect(nav()).toHaveAttribute("data-axis", "x");
    expect(nav().querySelector("ul")).not.toHaveClass("flex-col");
  });

  it("at the top sits centred in the header row, a row of icons beside their labels", () => {
    renderAt("/today", "top");
    expect(nav()).toHaveAttribute("data-position", "top");
    expect(nav()).toHaveAttribute("data-axis", "x");
    expect(nav()).toHaveClass("glass-menu", "fixed", "rounded-full", "left-1/2", "-translate-x-1/2", "z-40");
    // Its middle on the header's middle (0.75rem down, 2.75rem tall).
    expect(nav()).toHaveClass("top-[2.125rem]", "-translate-y-1/2");
    expect(nav().className).not.toMatch(/\bbottom-/);
    for (const link of within(nav()).getAllByRole("link")) expect(link).toHaveClass("flex-row");
  });

  it("on the left is a vertical rail, each icon over its full label", () => {
    renderAt("/today", "left");
    expect(nav()).toHaveAttribute("data-position", "left");
    expect(nav()).toHaveAttribute("data-axis", "y");
    expect(nav()).toHaveClass("glass-menu", "fixed", "z-40", "left-5", "top-1/2", "-translate-y-1/2", "w-24");
    expect(nav()).not.toHaveClass("left-1/2");
    expect(nav().querySelector("ul")).toHaveClass("flex-col");
    const links = within(nav()).getAllByRole("link");
    // The same five places, the same names and order: only the axis changes.
    expect(links.map((a) => a.getAttribute("aria-label"))).toEqual(PLACE_NAMES);
    for (const link of links) {
      expect(link).toHaveClass("flex-col", "w-full");
      expect(link).toHaveClass("focus-visible:ring-2", "focus-visible:ring-accent");
      // The full label shows on the rail, never the short one.
      expect(link.querySelector("[data-short-label]")).toBeNull();
    }
  });

  it("on the left the light measures down the rail and slides there", () => {
    layOutColumn();
    setReducedMotion(false);
    renderAt("/practice", "left");
    expect(indicator().style.top).toBe("70px");
    expect(indicator().style.height).toBe("60px");
    expect(indicator().style.left).toBe("6px");
    expect(indicator().style.width).toBe("84px");
    expect(indicator()).toHaveAttribute("data-moving", "false");
    fireEvent.click(screen.getByRole("link", { name: en.shell.places.ask }));
    expect(indicator().style.top).toBe("198px");
    expect(indicator()).toHaveAttribute("data-moving", "true");
  });

  it("on the left the light moves in place under reduced motion", () => {
    layOutColumn();
    setReducedMotion(true);
    renderAt("/today", "left");
    fireEvent.click(screen.getByRole("link", { name: en.shell.places.you }));
    expect(indicator().style.top).toBe("262px");
    expect(indicator()).toHaveAttribute("data-moving", "false");
  });

  it("measures again when the position changes on the same axis (bottom to top), without sliding", () => {
    layOut();
    setReducedMotion(false);
    const { rerender } = renderAt("/read", "bottom");
    expect(indicator().style.left).toBe("230px");
    expect(indicator().style.top).toBe("6px");
    // Top has less padding: every link moves up and left by 2 px.
    const before = { ...BOXES };
    for (const key of Object.keys(BOXES)) BOXES[key] = { ...BOXES[key], left: BOXES[key].left - 2 };
    const top = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetTop");
    Object.defineProperty(HTMLElement.prototype, "offsetTop", {
      configurable: true,
      get() {
        return BOXES[this.getAttribute?.("aria-label")] ? 4 : 0;
      },
    });
    try {
      rerender(
        <MemoryRouter initialEntries={["/read"]}>
          <GlassMenu position="top" />
        </MemoryRouter>,
      );
      expect(indicator().style.left).toBe("228px");
      expect(indicator().style.top).toBe("4px");
      expect(indicator()).toHaveAttribute("data-moving", "false");
    } finally {
      Object.assign(BOXES, before);
      Object.defineProperty(HTMLElement.prototype, "offsetTop", top);
    }
  });

  it("the light's slide runs on both axes, and not under reduced motion", () => {
    const css = readFileSync("src/index.css", "utf8");
    const at = css.indexOf("@utility menu-indicator");
    const rule = css.slice(at, css.indexOf("\n}", at));
    for (const prop of ["left", "width", "top", "height"]) {
      expect(rule).toMatch(new RegExp(`\\n\\s+${prop} 0\\.35s`));
    }
    expect(rule).toContain("prefers-reduced-motion: reduce");
  });
});
