import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { createRef } from "react";

import { ContinueCard, LibraryHeader, StatCard, Tile, TileGrid } from "..";

const wrap = (ui) => render(<MemoryRouter>{ui}</MemoryRouter>);

// Text straight on the sky may only use the on-sky roles (fg, link-sky).
const MUTED = /\btext-fg-[23]\b|\btext-accent/;

describe("Tile", () => {
  it("draws a progress bar only when progress is given", () => {
    wrap(
      <TileGrid label="Topics">
        <Tile title="Le passé composé" status="Learning" progress={0.456} to="/grammar/topics/pc" />
        <Tile title="Un article" status="3 min" to="/news/7" />
      </TileGrid>,
    );
    const withBar = screen.getByRole("link", { name: "Le passé composé Learning" });
    expect(withBar).toHaveAttribute("href", "/grammar/topics/pc");
    expect(withBar).toHaveClass("glass");
    const bar = within(withBar).getByRole("progressbar", { name: "Le passé composé" });
    expect(bar).toHaveAttribute("aria-valuenow", "46");
    expect(bar).toHaveAttribute("aria-valuemin", "0");
    expect(bar).toHaveAttribute("aria-valuemax", "100");

    const plain = screen.getByRole("link", { name: "Un article 3 min" });
    expect(within(plain).queryByRole("progressbar")).toBeNull();
  });

  it("keeps progress between 0 and 1, and draws an empty bar for 0", () => {
    wrap(
      <>
        <Tile title="Nouveau" status="New" progress={0} to="/a" />
        <Tile title="Trop" status="Done" progress={1.7} to="/b" />
      </>,
    );
    expect(screen.getByRole("progressbar", { name: "Nouveau" })).toHaveAttribute("aria-valuenow", "0");
    expect(screen.getByRole("progressbar", { name: "Trop" })).toHaveAttribute("aria-valuenow", "100");
  });

  it("TileGrid is a labelled list: two columns on a phone, up to four wide", () => {
    wrap(
      <TileGrid label="Grammar topics">
        <Tile title="Un" status="New" to="/1" />
        {false}
        <Tile title="Deux" status="New" to="/2" />
      </TileGrid>,
    );
    const list = screen.getByRole("list", { name: "Grammar topics" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(list).toHaveClass("grid-cols-2", "lg:grid-cols-4");
  });
});

describe("LibraryHeader", () => {
  const options = [
    { value: "", label: "All" },
    { value: "tenses", label: "Tenses" },
    { value: "pronouns", label: "Pronouns" },
  ];

  it("filters are single-select and labelled", async () => {
    const onChange = vi.fn();
    render(
      <LibraryHeader
        eyebrow="Practice"
        title="Grammar"
        filters={{ options, value: "tenses", onChange, label: "Grammar categories" }}
      />,
    );
    const group = screen.getByRole("group", { name: "Grammar categories" });
    const chips = within(group).getAllByRole("button");
    expect(chips.map((c) => c.getAttribute("aria-pressed"))).toEqual(["false", "true", "false"]);
    for (const chip of chips) expect(chip).toHaveClass("min-h-11");
    await userEvent.setup().click(screen.getByRole("button", { name: "Pronouns" }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith("pronouns");
  });

  it("chips carry a quiet count, named in words", () => {
    render(
      <LibraryHeader
        eyebrow="Practice"
        title="Grammar"
        filters={{
          options: [
            { value: "", label: "All" },
            { value: "tenses", label: "Les temps", meta: "2/4", name: "Les temps, 2 of 4 mastered" },
          ],
          value: "",
          onChange: () => {},
          label: "Grammar categories",
        }}
      />,
    );
    const chip = screen.getByRole("button", { name: "Les temps, 2 of 4 mastered" });
    expect(chip).toHaveTextContent("Les temps2/4");
    expect(screen.getByRole("button", { name: "All" })).toHaveTextContent(/^All$/);
  });

  it("keeps the line's room while it loads, so nothing shifts", () => {
    const { rerender } = render(<LibraryHeader eyebrow="Practice" title="Grammar" line="" />);
    const room = screen.getByRole("heading", { level: 1 }).nextElementSibling;
    expect(room.tagName).toBe("P");
    expect(room).toHaveAttribute("aria-hidden", "true");
    expect(room.textContent).toBe("\u00a0");
    rerender(<LibraryHeader eyebrow="Practice" title="Grammar" line="7 of 12 topics mastered" />);
    const line = screen.getByText("7 of 12 topics mastered");
    expect(line).not.toHaveAttribute("aria-hidden");
    rerender(<LibraryHeader eyebrow="Practice" title="Grammar" />);
    expect(screen.getByRole("heading", { level: 1 }).nextElementSibling).toBeNull();
  });

  it("puts the eyebrow and the title straight on the sky in on-sky text, with no filters when none are given", () => {
    const titleRef = createRef();
    render(<LibraryHeader eyebrow="Practice" title="Grammar" line="7 of 12 topics mastered" titleRef={titleRef} />);
    const title = screen.getByRole("heading", { level: 1, name: "Grammar" });
    expect(titleRef.current).toBe(title);
    expect(title).toHaveAttribute("tabindex", "-1");
    for (const el of [title, screen.getByText("Practice"), screen.getByText("7 of 12 topics mastered")]) {
      expect(el).toHaveClass("text-fg");
      expect(el.className).not.toMatch(MUTED);
    }
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("chips on the sky are glass with on-sky text, the chosen one solid accent", () => {
    render(
      <LibraryHeader
        eyebrow="Practice"
        title="Grammar"
        filters={{ options, value: "", onChange: () => {}, label: "Grammar categories" }}
      />,
    );
    const all = screen.getByRole("button", { name: "All" });
    const tenses = screen.getByRole("button", { name: "Tenses" });
    expect(all).toHaveClass("bg-accent", "text-on-accent");
    expect(tenses).toHaveClass("glass", "text-fg");
    expect(tenses.className).not.toMatch(MUTED);
  });
});

describe("ContinueCard and StatCard", () => {
  it("ContinueCard is one glass link with its label, title, line and an optional bar", () => {
    wrap(
      <>
        <ContinueCard label="Continue with" title="Le passé composé" line="45% mastered" progress={0.45} to="/grammar/topics/pc" />
        <ContinueCard label="Recommended for you" title="Le plus-que-parfait" line="Not started" to="/grammar/topics/pqp" />
      </>,
    );
    const card = screen.getByRole("link", { name: "Continue with Le passé composé 45% mastered" });
    expect(card).toHaveAttribute("href", "/grammar/topics/pc");
    expect(card).toHaveClass("glass");
    expect(within(card).getByRole("progressbar", { name: "Le passé composé" })).toHaveAttribute("aria-valuenow", "45");
    const fresh = screen.getByRole("link", { name: "Recommended for you Le plus-que-parfait Not started" });
    expect(within(fresh).queryByRole("progressbar")).toBeNull();
  });

  it("StatCard shows a label and a value, and a link only when given an action", () => {
    wrap(
      <>
        <StatCard label="Due to review" value="3 topics" />
        <StatCard label="Due cards" value="6" action={{ label: "Review them", to: "/practice/srs" }} />
      </>,
    );
    const [first, second] = screen.getAllByRole("term").map((dt) => dt.closest(".glass"));
    expect(first).toHaveClass("glass");
    expect(within(first).getByRole("term")).toHaveTextContent("Due to review");
    expect(within(first).getByRole("definition")).toHaveTextContent("3 topics");
    expect(within(first).queryByRole("link")).toBeNull();
    expect(within(second).getByRole("link", { name: "Review them" })).toHaveAttribute("href", "/practice/srs");
  });
});
