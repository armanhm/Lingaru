import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import en from "../../../../locales/en.json";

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

// What a page does: the section from the URL, or none (the list on a phone).
function SectionPage() {
  const { pathname } = useLocation();
  const key = pathname.split("/")[2] ?? null;
  const current = SECTIONS.some((s) => s.key === key) ? key : null;
  const shown = current ?? SECTIONS[0].key;
  return (
    <SettingsLayout title="Settings" sections={SECTIONS} current={current} basePath="/settings">
      <p>{shown} body</p>
    </SettingsLayout>
  );
}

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

  it("/settings is the list on a phone and the first section on wide screens", () => {
    renderAt("/settings");
    // The list shows at every width; the section only from lg.
    expect(list()).not.toHaveClass("hidden");
    expect(body()).toHaveClass("hidden", "lg:block");
    expect(screen.getByText("profile body")).toBeInTheDocument();
    // No back control on the list itself, and the page title is the heading.
    expect(screen.queryByRole("link", { name: en.settingsLayout.back.replace("{{title}}", "Settings") })).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Settings" })).not.toHaveClass("sr-only");
    // Nothing claims to be the current page, but the first reads as chosen on wide screens.
    const first = within(list()).getByRole("link", { name: "Profile" });
    expect(first).not.toHaveAttribute("aria-current");
    expect(first.className).toMatch(/lg:bg-/);
  });

  it("/settings/<section> shows the section with a way back; the list waits on wide screens", () => {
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

  it("text on the sky uses the on-sky roles; the list is glass", () => {
    renderAt("/settings/profile");
    expect(screen.getByRole("heading", { level: 1 }).className).not.toMatch(MUTED);
    expect(screen.getByRole("heading", { level: 2 }).className).not.toMatch(MUTED);
    expect(screen.getByRole("link", { name: "Back to Settings" }).className).not.toMatch(MUTED);
    expect(within(list()).getByRole("list")).toHaveClass("glass");
  });
});

describe("SettingsGroup and SettingsRow", () => {
  it("a group is a titled glass panel; its title and line sit on the sky", () => {
    render(
      <SettingsGroup title="Flashcards" description="Your daily review">
        <SettingsRow label="Cards" control={<span>20</span>} />
      </SettingsGroup>,
    );
    const group = screen.getByRole("region", { name: "Flashcards" });
    const title = within(group).getByRole("heading", { level: 3, name: "Flashcards" });
    expect(title.className).not.toMatch(MUTED);
    expect(within(group).getByText("Your daily review").className).not.toMatch(MUTED);
    expect(within(group).getByText("Cards").closest(".glass")).not.toBeNull();
    expect(title.closest(".glass")).toBeNull();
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
