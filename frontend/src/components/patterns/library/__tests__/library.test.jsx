import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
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

  it("can mark its title's language", () => {
    wrap(
      <>
        <Tile title="Compréhension écrite" status="Not started" to="/exam-prep/CE" lang="fr" />
        <Tile title="Reading" status="New" to="/r" />
      </>,
    );
    // A long word breaks with a hyphen in the title's language.
    expect(screen.getByText("Compréhension écrite")).toHaveAttribute("lang", "fr");
    expect(screen.getByText("Compréhension écrite")).toHaveClass("hyphens-auto");
    expect(screen.getByText("Reading")).not.toHaveAttribute("lang");
    expect(screen.getByText("Reading")).not.toHaveClass("hyphens-auto");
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

  it("every tile of a TileGrid shares one height: equal rows, each tile filling its cell, never clipped", () => {
    wrap(
      <TileGrid label="Grammar topics">
        <Tile title="Un" status="New" to="/1" />
        <Tile title="Les déclencheurs du subjonctif : vue d'ensemble" status="Learning" progress={0.4} to="/2" />
      </TileGrid>,
    );
    const list = screen.getByRole("list", { name: "Grammar topics" });
    // Equal rows across the whole grid, the items stretched (no alignment
    // that would shrink them to their content).
    expect(list).toHaveClass("grid", "auto-rows-fr");
    expect(list.className).not.toMatch(/items-(start|center|end)/);
    for (const li of within(list).getAllByRole("listitem")) {
      expect(li.className).not.toMatch(/self-(start|center|end)/);
      const tile = li.firstChild;
      expect(tile).toHaveClass("h-full", "flex", "flex-col", "justify-between");
      expect(tile.className).not.toMatch(/(^|\s)(h-\d|max-h-|overflow-hidden|line-clamp|truncate)/);
    }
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

  it("gives a chip its lang when the option has one", () => {
    render(
      <LibraryHeader
        eyebrow="Read"
        title="News"
        filters={{
          options: [
            { value: "", label: "Tous", lang: "fr" },
            { value: "tenses", label: "Tenses" },
          ],
          value: "",
          onChange: () => {},
          label: "Topics",
        }}
      />,
    );
    expect(screen.getByRole("button", { name: "Tous" })).toHaveAttribute("lang", "fr");
    expect(screen.getByRole("button", { name: "Tenses" })).not.toHaveAttribute("lang");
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

  it("draws more filter rows under the first, each its own labelled group", async () => {
    const onCategory = vi.fn();
    const onLevel = vi.fn();
    const onMastery = vi.fn();
    render(
      <LibraryHeader
        eyebrow="Practice"
        title="Grammar"
        filters={{ options, value: "", onChange: onCategory, label: "Category" }}
        moreFilters={[
          {
            options: [
              { value: "", label: "All" },
              { value: "A1", label: "A1" },
              { value: "B1", label: "B1" },
            ],
            value: "",
            onChange: onLevel,
            label: "Level",
          },
          {
            options: [
              { value: "all", label: "All" },
              { value: "learning", label: "Learning" },
            ],
            value: "all",
            onChange: onMastery,
            label: "Mastery",
          },
        ]}
      />,
    );
    const groups = screen.getAllByRole("group");
    expect(groups.map((g) => g.getAttribute("aria-label"))).toEqual(["Category", "Level", "Mastery"]);
    const level = screen.getByRole("group", { name: "Level" });
    await userEvent.setup().click(within(level).getByRole("button", { name: "B1" }));
    expect(onLevel).toHaveBeenCalledTimes(1);
    expect(onLevel).toHaveBeenCalledWith("B1");
    expect(onCategory).not.toHaveBeenCalled();
    expect(onMastery).not.toHaveBeenCalled();
  });

  it("without more filters, draws one row as before", () => {
    render(
      <LibraryHeader
        eyebrow="Practice"
        title="Grammar"
        filters={{ options, value: "", onChange: () => {}, label: "Category" }}
      />,
    );
    expect(screen.getAllByRole("group")).toHaveLength(1);
  });
});

// The filters sit in one row under the title (never beside it, never
// wrapping into a wall): the row scrolls sideways with no scrollbar, fades
// at an edge while there is more that way, and keeps the chosen chip in view.
describe("LibraryHeader filter row", () => {
  const many = [
    { value: "", label: "All" },
    ...Array.from({ length: 8 }, (_, i) => ({
      value: `c${i}`,
      label: `Catégorie ${i}`,
      meta: `0/${i + 1}`,
      name: `Catégorie ${i}, 0 of ${i + 1} mastered`,
    })),
  ];
  const renderHeader = (value = "") =>
    render(
      <LibraryHeader
        eyebrow="Practice"
        title="Grammar Booster"
        line="0 of 59 topics mastered"
        filters={{ options: many, value, onChange: () => {}, label: "Grammar categories" }}
      />,
    );
  const group = () => screen.getByRole("group", { name: "Grammar categories" });
  const row = () => group().parentElement;
  const size = (el, { scrollWidth, clientWidth, scrollLeft = 0 }) => {
    Object.defineProperty(el, "scrollWidth", { configurable: true, value: scrollWidth });
    Object.defineProperty(el, "clientWidth", { configurable: true, value: clientWidth });
    el.scrollLeft = scrollLeft;
  };

  it("puts the chips under the title in one row that scrolls sideways with no scrollbar", () => {
    renderHeader();
    const header = screen.getByRole("banner");
    expect(header.className).not.toMatch(/\b(sm:)?flex-row\b/);
    const title = screen.getByRole("heading", { level: 1 });
    // The title block comes first, the row after it, both straight in the header.
    expect(header.firstElementChild).toContainElement(title);
    expect(header.lastElementChild).toBe(row());
    expect(header.firstElementChild).not.toContainElement(group());
    expect(row()).toHaveClass("overflow-x-auto", "scrollbar-none");
    // One row: the chips take their own width and never wrap.
    expect(group()).toHaveClass("w-max", "flex-nowrap");
    expect(group()).not.toHaveClass("flex-wrap");
  });

  it("turns a mouse wheel into sideways scrolling while the row can move, then lets the page scroll", () => {
    renderHeader();
    const el = row();
    size(el, { scrollWidth: 1200, clientWidth: 380 });
    // Down while there is more to the right: the row moves, the page does not.
    expect(fireEvent.wheel(el, { deltaY: 100 })).toBe(false);
    expect(el.scrollLeft).toBe(100);
    // It stops at the end...
    el.scrollLeft = 800;
    expect(fireEvent.wheel(el, { deltaY: 100 })).toBe(false);
    expect(el.scrollLeft).toBe(820);
    // ...where the wheel scrolls the page again.
    expect(fireEvent.wheel(el, { deltaY: 100 })).toBe(true);
    expect(el.scrollLeft).toBe(820);
    // Up moves it back, and at the start the page scrolls.
    expect(fireEvent.wheel(el, { deltaY: -900 })).toBe(false);
    expect(el.scrollLeft).toBe(0);
    expect(fireEvent.wheel(el, { deltaY: -100 })).toBe(true);
    // A sideways gesture (a trackpad) is left to the browser.
    expect(fireEvent.wheel(el, { deltaX: 80, deltaY: 10 })).toBe(true);
    expect(el.scrollLeft).toBe(0);
  });

  it("leaves a trackpad pinch (a wheel with ctrlKey) to the page zoom", () => {
    renderHeader();
    const el = row();
    size(el, { scrollWidth: 1200, clientWidth: 380 });
    expect(fireEvent.wheel(el, { deltaY: 100, ctrlKey: true })).toBe(true);
    expect(el.scrollLeft).toBe(0);
  });

  it("lets a wheel scroll the page when every chip fits", () => {
    renderHeader();
    const el = row();
    size(el, { scrollWidth: 380, clientWidth: 380 });
    expect(fireEvent.wheel(el, { deltaY: 100 })).toBe(true);
    expect(el.scrollLeft).toBe(0);
  });

  it("leaves room for the focus ring and keeps a tabbed chip clear of the fades", () => {
    renderHeader();
    // ring-2 + ring-offset-2 = 4px: the row pads 4px (p-1) on every side and
    // pulls itself back by as much, so the chips line up with the title.
    expect(row()).toHaveClass("p-1", "-mx-1", "scroll-px-8");
  });

  it("fades its end while there is more to the right, its start once scrolled", () => {
    renderHeader();
    const el = row();
    size(el, { scrollWidth: 1200, clientWidth: 380 });
    fireEvent.scroll(el);
    expect(el).toHaveClass("scroll-more-end");
    expect(el).not.toHaveClass("scroll-more-start");

    size(el, { scrollWidth: 1200, clientWidth: 380, scrollLeft: 300 });
    fireEvent.scroll(el);
    expect(el).toHaveClass("scroll-more-start", "scroll-more-end");

    size(el, { scrollWidth: 1200, clientWidth: 380, scrollLeft: 820 });
    fireEvent.scroll(el);
    expect(el).toHaveClass("scroll-more-start");
    expect(el).not.toHaveClass("scroll-more-end");
  });

  it("does not fade when every chip fits", () => {
    renderHeader();
    const el = row();
    size(el, { scrollWidth: 380, clientWidth: 380 });
    fireEvent.scroll(el);
    expect(el).not.toHaveClass("scroll-more-start");
    expect(el).not.toHaveClass("scroll-more-end");
  });

  it("scrolls the chosen chip into view, clear of the fade", () => {
    const { rerender } = renderHeader("");
    const el = row();
    size(el, { scrollWidth: 1200, clientWidth: 380 });
    const last = screen.getByRole("button", { name: "Catégorie 7, 0 of 8 mastered" });
    Object.defineProperty(last, "offsetLeft", { configurable: true, value: 1040 });
    Object.defineProperty(last, "offsetWidth", { configurable: true, value: 150 });
    rerender(
      <LibraryHeader
        eyebrow="Practice"
        title="Grammar Booster"
        line="0 of 59 topics mastered"
        filters={{ options: many, value: "c7", onChange: () => {}, label: "Grammar categories" }}
      />,
    );
    // Its right edge (1190) plus the 32px fade, minus the 380px it shows.
    expect(el.scrollLeft).toBe(1190 + 32 - 380);

    const first = screen.getByRole("button", { name: "All" });
    Object.defineProperty(first, "offsetLeft", { configurable: true, value: 4 });
    Object.defineProperty(first, "offsetWidth", { configurable: true, value: 60 });
    rerender(
      <LibraryHeader
        eyebrow="Practice"
        title="Grammar Booster"
        line="0 of 59 topics mastered"
        filters={{ options: many, value: "", onChange: () => {}, label: "Grammar categories" }}
      />,
    );
    expect(el.scrollLeft).toBe(0);
  });

  it("keeps each chip's count and its name in words", () => {
    renderHeader();
    const chip = screen.getByRole("button", { name: "Catégorie 2, 0 of 3 mastered" });
    expect(chip).toHaveTextContent("Catégorie 20/3");
    expect(chip).toHaveClass("glass", "text-fg");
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

  it("StatCard shows an optional detail under its value", () => {
    wrap(<StatCard label="Days in a row" value="4" detail="Your longest: 9" />);
    const [value, detail] = screen.getAllByRole("definition");
    expect(value).toHaveTextContent("4");
    expect(detail).toHaveTextContent("Your longest: 9");
    expect(detail).toHaveClass("text-small", "text-fg-2");
    expect(value.compareDocumentPosition(detail) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
