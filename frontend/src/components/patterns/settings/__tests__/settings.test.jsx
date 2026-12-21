import { afterEach, describe, it, expect, vi } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

import { Segmented, SettingsGroup, SettingsLayout, SettingsRow, Stepper } from "..";
import { Switch } from "../../../ui";

// Text straight on the sky may only use the on-sky roles (fg, link-sky).
const MUTED = /\btext-fg-[23]\b|\btext-accent/;

const SECTIONS = [
  { key: "profile", label: "Profile" },
  { key: "appearance", label: "Appearance" },
  { key: "memory", label: "Memory" },
];

function Where() {
  const { pathname } = useLocation();
  return <p data-testid="where">{pathname}</p>;
}

// What a page does: the section from the URL, or none at /settings; the
// layout says which section to draw.
const drawn = vi.fn();
function SectionPage() {
  const { pathname } = useLocation();
  const key = pathname.split("/")[2] ?? null;
  const current = SECTIONS.some((s) => s.key === key) ? key : null;
  return (
    <SettingsLayout title="Settings" sections={SECTIONS} current={current} basePath="/settings">
      {(shown) => {
        drawn(shown);
        return <p>{shown} body</p>;
      }}
    </SettingsLayout>
  );
}

// The window's width as matchMedia reports it; `resize` flips it and tells
// the listeners, as a browser does.
function screenWidth(wide) {
  const listeners = new Set();
  const list = {
    matches: wide,
    media: "(min-width: 64rem)",
    addEventListener: (_, fn) => listeners.add(fn),
    removeEventListener: (_, fn) => listeners.delete(fn),
  };
  window.matchMedia = vi.fn(() => list);
  return {
    resize(next) {
      list.matches = next;
      act(() => listeners.forEach((fn) => fn()));
    },
  };
}

afterEach(() => {
  delete window.matchMedia;
  drawn.mockClear();
});

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/settings" element={<SectionPage />} />
        <Route path="/settings/:section" element={<SectionPage />} />
        <Route path="/elsewhere" element={<p>elsewhere</p>} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );
}

const list = () => screen.getByRole("navigation", { name: "Settings" });
const body = () => screen.getByText(/ body$/).closest("section");

describe("SettingsLayout", () => {
  it("lists the sections in order, each a link to its own address", () => {
    renderAt("/settings/appearance");
    const links = within(list()).getAllByRole("link");
    expect(links.map((a) => a.textContent)).toEqual(["Profile", "Appearance", "Memory"]);
    expect(links.map((a) => a.getAttribute("href"))).toEqual([
      "/settings/profile",
      "/settings/appearance",
      "/settings/memory",
    ]);
    expect(within(list()).getByRole("link", { name: "Appearance" })).toHaveAttribute("aria-current", "page");
    expect(within(list()).getByRole("link", { name: "Profile" })).not.toHaveAttribute("aria-current");
  });

  it("/settings on a phone is the list alone: no section is drawn", () => {
    screenWidth(false);
    renderAt("/settings");
    expect(list()).not.toHaveClass("hidden");
    expect(screen.queryByText(/ body$/)).toBeNull();
    expect(drawn).not.toHaveBeenCalled();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    // No back control on the list itself, and the page title is the heading.
    expect(screen.queryByRole("link", { name: "Back to Settings" })).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).not.toHaveClass("sr-only");
    expect(within(list()).getByRole("link", { name: "Profile" }).className).not.toMatch(/(^|\s)bg-/);
  });

  it("/settings on a wide screen draws the first section beside the list, from the first render", () => {
    screenWidth(true);
    renderAt("/settings");
    expect(drawn.mock.calls[0]).toEqual(["profile"]);
    expect(list()).not.toHaveClass("hidden");
    expect(body()).not.toHaveClass("hidden");
    expect(screen.getByText("profile body")).toBeInTheDocument();
    // No redirect: the address stays /settings.
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/settings$/);
    // Nothing claims to be the current page, but the first reads as chosen.
    const first = within(list()).getByRole("link", { name: "Profile" });
    expect(first).not.toHaveAttribute("aria-current");
    expect(first.className).toMatch(/bg-\(--sheet-fill\)/);
  });

  it("keeps a gap between the list's items, and a hovered item differs from the chosen one", () => {
    screenWidth(true);
    renderAt("/settings");
    const ul = list().querySelector("ul");
    expect(ul).toHaveClass("lg:grid", "lg:gap-1");
    const chosen = within(list()).getByRole("link", { name: "Profile" });
    const other = within(list()).getAllByRole("link").find((link) => link !== chosen);
    // Chosen: the solid sheet pill with bold text, which hover does not change.
    expect(chosen).toHaveClass("bg-(--sheet-fill)", "font-semibold");
    expect(chosen.className).not.toMatch(/hover:bg-/);
    // Another item: only a faint tint of that fill on hover, never the pill.
    expect(other).toHaveClass("hover:bg-[color-mix(in_srgb,var(--sheet-fill)_40%,transparent)]");
    expect(other.className).not.toMatch(/(^|\s)bg-/);
    expect(other).not.toHaveClass("font-semibold");
  });

  it("follows the window across the breakpoint", () => {
    const width = screenWidth(true);
    renderAt("/settings");
    expect(screen.getByText("profile body")).toBeInTheDocument();
    width.resize(false);
    expect(screen.queryByText("profile body")).toBeNull();
    width.resize(true);
    expect(screen.getByText("profile body")).toBeInTheDocument();
  });

  it("without matchMedia it takes the wide layout", () => {
    renderAt("/settings");
    expect(screen.getByText("profile body")).toBeInTheDocument();
  });

  it("/settings/<section> shows the section with a way back; the list waits on wide screens", () => {
    screenWidth(false);
    renderAt("/settings/memory");
    expect(list()).toHaveClass("hidden", "lg:block");
    expect(body()).not.toHaveClass("hidden");
    expect(screen.getByText("memory body")).toBeInTheDocument();
    expect(within(body()).getByRole("heading", { level: 2, name: "Memory" })).toBeInTheDocument();
    const back = screen.getByRole("link", { name: "Back to Settings" });
    expect(back).toHaveAttribute("href", "/settings");
    expect(back).toHaveClass("lg:hidden");
  });

  it("the way back returns to the list: back in history after coming from it", async () => {
    const user = userEvent.setup();
    renderAt("/settings");
    await user.click(within(list()).getByRole("link", { name: "Memory" }));
    expect(screen.getByTestId("where")).toHaveTextContent("/settings/memory");
    await user.click(screen.getByRole("link", { name: "Back to Settings" }));
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/settings$/);
  });

  it("opened from elsewhere, the way back goes to the list", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/elsewhere", "/settings/memory"]} initialIndex={1}>
        <Routes>
          <Route path="/settings" element={<SectionPage />} />
          <Route path="/settings/:section" element={<SectionPage />} />
          <Route path="/elsewhere" element={<p>elsewhere</p>} />
        </Routes>
        <Where />
      </MemoryRouter>,
    );
    await user.click(screen.getByRole("link", { name: "Back to Settings" }));
    expect(screen.getByTestId("where")).toHaveTextContent(/^\/settings$/);
  });

  it("opening a section from the list moves focus to its heading", async () => {
    const user = userEvent.setup();
    renderAt("/settings");
    await user.click(within(list()).getByRole("link", { name: "Appearance" }));
    expect(screen.getByRole("heading", { level: 2, name: "Appearance" })).toHaveFocus();
  });

  it("both columns begin with a glass edge: the section's first visible box is a group's panel", () => {
    screenWidth(true);
    render(
      <MemoryRouter initialEntries={["/settings/profile"]}>
        <SettingsLayout title="Settings" sections={SECTIONS} current="profile" basePath="/settings">
          {() => (
            <form>
              <SettingsGroup title="Account" description="How you appear">
                <SettingsRow label="Name" control={<span>Camille</span>} />
              </SettingsGroup>
            </form>
          )}
        </SettingsLayout>
      </MemoryRouter>,
    );
    // Left: the list's first box is its glass panel.
    expect(list().firstElementChild).toHaveClass("glass");
    // Right: before the first glass panel there is only the section's h2,
    // which wide screens keep for screen readers alone (lg:sr-only); nothing
    // on the way down to the panel adds room above it.
    const column = screen.getByRole("heading", { level: 2, name: "Profile" }).closest("section");
    const panel = column.querySelector(".glass");
    expect(panel).toBe(screen.getByRole("region", { name: "Account" }));
    expect(within(panel).getByRole("heading", { level: 3, name: "Account" })).toBeInTheDocument();
    for (const el of column.querySelectorAll("*")) {
      if (el === panel) break;
      if (el.contains(panel)) {
        expect(el.className, el.tagName).not.toMatch(/(^|\s)(lg:)?(mt|pt|my|py|m|p)-/);
        continue;
      }
      expect(el.tagName, el.textContent).toBe("H2");
      expect(el).toHaveClass("lg:sr-only");
    }
    // Both columns start the grid's row at its top.
    expect(column.parentElement).toHaveClass("lg:items-start");
  });

  it("text on the sky uses the on-sky roles; the list is glass", () => {
    renderAt("/settings/profile");
    expect(screen.getByRole("heading", { level: 1 }).className).not.toMatch(MUTED);
    expect(screen.getByRole("heading", { level: 2 }).className).not.toMatch(MUTED);
    expect(screen.getByRole("link", { name: "Back to Settings" }).className).not.toMatch(MUTED);
    expect(within(list()).getByRole("list")).toHaveClass("glass");
  });
});

describe("SettingsGroup and SettingsRow", () => {
  it("a group is one glass panel: its title and line are the panel's header, then the rows", () => {
    render(
      <SettingsGroup title="Flashcards" description="Your daily review">
        <SettingsRow label="Cards" control={<span>20</span>} />
      </SettingsGroup>,
    );
    const group = screen.getByRole("region", { name: "Flashcards" });
    // The group itself is the panel, so it begins with a glass edge.
    expect(group).toHaveClass("glass", "rounded-panel");
    const title = within(group).getByRole("heading", { level: 3, name: "Flashcards" });
    const line = within(group).getByText("Your daily review");
    // The header is the panel's first child and holds the title, then the line.
    const header = group.firstElementChild;
    expect(header).toContainElement(title);
    expect(header).toContainElement(line);
    expect(title.closest(".glass")).toBe(group);
    expect(within(group).getByText("Cards").closest(".glass")).toBe(group);
    // On glass: the title in fg, the line in fg-2 (a muted role glass carries).
    expect(title).toHaveClass("text-fg");
    expect(line).toHaveClass("text-fg-2");
  });

  it("a group's heading is an h3 by default; a page outside SettingsLayout sets its level", () => {
    render(
      <>
        <h1>Note</h1>
        <SettingsGroup title="Text" level={2}>
          <SettingsRow label="Title" control={<span>Les verbes</span>} />
        </SettingsGroup>
      </>,
    );
    const heading = screen.getByRole("heading", { level: 2, name: "Text" });
    expect(heading.className).toContain("text-body");
    expect(screen.getByRole("region", { name: "Text" })).toContainElement(heading);
  });

  it("a row labels its control, with an optional line under the label", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(
      <SettingsRow
        label="Autoplay audio"
        hint="Read the word aloud"
        htmlFor="autoplay"
        control={<Switch id="autoplay" checked={false} onCheckedChange={onChange} />}
      />,
    );
    const toggle = screen.getByRole("switch", { name: "Autoplay audio" });
    expect(screen.getByText("Read the word aloud")).toBeInTheDocument();
    await user.click(toggle);
    expect(onChange).toHaveBeenCalledWith(true);
  });
});

describe("Segmented", () => {
  const options = [
    { value: "sky", label: "Follow my sky" },
    { value: "day", label: "Always day" },
    { value: "night", label: "Always night" },
  ];

  it("is a labelled radio group: one checked, a choice calls onChange", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<Segmented label="Sky" options={options} value="sky" onChange={onChange} />);
    const group = screen.getByRole("radiogroup", { name: "Sky" });
    expect(within(group).getAllByRole("radio")).toHaveLength(3);
    expect(screen.getByRole("radio", { name: "Follow my sky" })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: "Always night" }));
    expect(onChange).toHaveBeenCalledWith("night");
  });

  it("arrow keys move the choice", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<Segmented label="Sky" options={options} value="sky" onChange={onChange} />);
    screen.getByRole("radio", { name: "Follow my sky" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(onChange).toHaveBeenCalledWith("day");
  });

  it("can be turned off while a change saves", () => {
    render(<Segmented label="Language" options={options} value="sky" onChange={() => {}} disabled />);
    for (const radio of screen.getAllByRole("radio")) expect(radio).toBeDisabled();
  });

  it("two groups on one page do not share their choice", () => {
    render(
      <>
        <Segmented label="One" options={options} value="sky" onChange={() => {}} />
        <Segmented label="Two" options={options} value="night" onChange={() => {}} />
      </>,
    );
    const one = within(screen.getByRole("radiogroup", { name: "One" }));
    const two = within(screen.getByRole("radiogroup", { name: "Two" }));
    expect(one.getByRole("radio", { name: "Follow my sky" })).toBeChecked();
    expect(two.getByRole("radio", { name: "Always night" })).toBeChecked();
  });
});

describe("Stepper", () => {
  it("steps by `step` within min and max, with named buttons", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(
      <Stepper label="Cards per session" value={20} min={5} max={25} step={5} onChange={onChange} />,
    );
    expect(screen.getByRole("group", { name: "Cards per session" })).toBeInTheDocument();
    expect(screen.getByText("20")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "More: Cards per session" }));
    expect(onChange).toHaveBeenLastCalledWith(25);
    await user.click(screen.getByRole("button", { name: "Less: Cards per session" }));
    expect(onChange).toHaveBeenLastCalledWith(15);

    // At the top the More button stays focusable but does nothing.
    onChange.mockClear();
    rerender(<Stepper label="Cards per session" value={25} min={5} max={25} step={5} onChange={onChange} />);
    const more = screen.getByRole("button", { name: "More: Cards per session" });
    expect(more).toHaveAttribute("aria-disabled", "true");
    expect(more).not.toBeDisabled();
    await user.click(more);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("announces the new value", () => {
    render(<Stepper label="Rounds" value={8} min={1} max={20} onChange={() => {}} />);
    expect(screen.getByText("8")).toHaveAttribute("aria-live", "polite");
  });
});

describe("Settings pattern details", () => {
  it("a stepper button at its limit keeps its glass fill on hover", () => {
    render(<Stepper label="Rounds" value={20} min={1} max={20} onChange={() => {}} />);
    const more = screen.getByRole("button", { name: "More: Rounds" });
    expect(more).toHaveClass("glass-control", "not-aria-disabled:hover:bg-(--sheet-fill)");
    expect(more.className).not.toMatch(/aria-disabled:hover:bg-transparent/);
  });

  it("an option can say its own language", () => {
    render(
      <Segmented
        label="Language"
        options={[
          { value: "en", label: "English", lang: "en" },
          { value: "fr", label: "Français", lang: "fr" },
        ]}
        value="en"
        onChange={() => {}}
      />,
    );
    expect(screen.getByText("Français").closest("label")).toHaveAttribute("lang", "fr");
    expect(screen.getByRole("radio", { name: "Français" })).toBeInTheDocument();
  });

  it("a danger group edges its panel in the error colour; its title heads the same panel", () => {
    render(
      <SettingsGroup title="Danger zone" description="Cannot be undone" tone="danger">
        <p>Delete</p>
      </SettingsGroup>,
    );
    const panel = screen.getByText("Delete").closest(".glass");
    expect(panel).toHaveClass("outline-err");
    expect(screen.getByRole("heading", { name: "Danger zone" }).closest(".glass")).toBe(panel);
    expect(screen.getByRole("heading", { name: "Danger zone" })).toHaveClass("text-fg");
  });
});
