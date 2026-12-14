import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { Sheet, SheetLine, SheetBlock, SheetTitle, SheetHeading, SheetGap, MarginNote, SHEET_FOCUS } from "./Sheet";

const css = readFileSync("src/index.css", "utf8");

describe("Sheet", () => {
  it("lays one sheet on what lies behind it, centred and at most 760 px wide", () => {
    const { container } = render(<Sheet>content</Sheet>);
    const desk = container.firstChild;
    expect(desk).toHaveClass("min-h-full", "flex", "flex-col");
    // No fill of its own: the sky, or the glass sheet, shows around the page.
    expect(desk.className).not.toMatch(/(^|\s)bg-/);
    const sheet = desk.firstChild;
    expect(sheet).toHaveClass("bg-sheet", "border", "border-line", "rounded-[6px]", "max-w-[760px]", "mx-auto", "w-full");
    expect(sheet.className).not.toMatch(/shadow/);
    expect(sheet).toHaveTextContent("content");
  });

  it("is at least as tall as the area it lies in, less the space around it", () => {
    const { container } = render(<Sheet>short</Sheet>);
    expect(container.firstChild.firstChild).toHaveClass("flex-1");
  });

  it("draws a pale margin line the full height of the sheet, 14 px in (30 px from md), as decoration", () => {
    render(<Sheet>content</Sheet>);
    const line = screen.getByTestId("sheet-margin");
    expect(line).toHaveAttribute("aria-hidden", "true");
    expect(line).toHaveClass("absolute", "inset-y-0", "border-l", "border-margin", "left-[14px]", "md:left-[30px]");
  });

  it("starts the content to the right of the margin line", () => {
    const { container } = render(<Sheet>content</Sheet>);
    expect(container.firstChild.firstChild).toHaveClass("pl-[30px]", "md:pl-[52px]", "lg:pl-[58px]");
  });

  it("has no ruling any more", () => {
    expect(css).not.toMatch(/sheet-ruling/);
    expect(css).not.toMatch(/--pp-rule/);
  });

  it("gives links and buttons in a line a 44 px hit area that does not change the layout", () => {
    const rule = css.match(/\.sheet-hit::after\s*{[^}]*}/)[0];
    expect(rule).toContain("height: 44px");
    expect(rule).toContain("position: absolute");
    // At least 44 px wide as well, centred on the element.
    expect(rule).toContain("width: max(100%, 44px)");
    expect(rule).toContain("left: 50%");
    expect(rule).toContain("translate(-50%, -50%)");
    render(
      <SheetLine>
        <a href="/x" className="sheet-hit">
          go
        </a>
      </SheetLine>,
    );
    expect(screen.getByRole("link", { name: "go" })).toHaveClass("sheet-hit");
  });
});

describe("SheetLine", () => {
  it("puts the note after the content, on the same baseline", () => {
    render(<SheetLine note="2 of 10">Marks</SheetLine>);
    const note = screen.getByText("2 of 10");
    const text = screen.getByText("Marks");
    expect(note.tagName).toBe("SPAN");
    expect(note).toHaveClass("text-pen", "italic", "font-editorial", "whitespace-nowrap", "shrink-0");
    expect(note.parentElement).toBe(text.parentElement);
    expect(note.parentElement).toHaveClass("flex", "items-baseline");
    expect(text.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("lets the content shrink before the note does", () => {
    render(<SheetLine note="all time">Ranking</SheetLine>);
    expect(screen.getByText("Ranking")).toHaveClass("min-w-0");
  });

  it("does not hide the note from assistive technology", () => {
    render(<SheetLine note="2 of 10">Marks</SheetLine>);
    expect(screen.getByText("2 of 10")).not.toHaveAttribute("aria-hidden");
  });

  it("is only its content without a note, with no fixed height", () => {
    const { container } = render(<SheetLine>Marks</SheetLine>);
    expect(container.firstChild).toHaveTextContent("Marks");
    expect(container.firstChild.style.minHeight).toBe("");
    expect(container.querySelector(".text-pen")).toBeNull();
  });

  it("renders as the element asked for", () => {
    render(
      <ol>
        <SheetLine as="li">row</SheetLine>
      </ol>,
    );
    expect(screen.getByRole("listitem")).toBeInTheDocument();
  });
});

describe("SheetBlock", () => {
  it("holds non-text content with no fixed height", () => {
    const { container } = render(<SheetBlock className="mt-4">block</SheetBlock>);
    expect(container.firstChild).toHaveClass("min-w-0", "mt-4");
    expect(container.firstChild.style.minHeight).toBe("");
  });
});

describe("SheetTitle", () => {
  it("is a 40 px serif h1 (34 px below md) in ink, with space before what follows", () => {
    const { container } = render(<SheetTitle>Progress</SheetTitle>);
    const h1 = screen.getByRole("heading", { level: 1, name: "Progress" });
    expect(h1).toHaveClass("font-editorial", "text-[34px]", "md:text-[40px]", "text-accent-strong", "break-words", "m-0");
    expect(h1).not.toHaveClass("truncate");
    expect(container.firstChild).toHaveClass("mb-5", "md:mb-7");
  });

  it("can take focus from code (after a retry) but is not in the tab order", () => {
    const ref = { current: null };
    render(<SheetTitle ref={ref}>Progress</SheetTitle>);
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(ref.current).toBe(h1);
    expect(h1).toHaveAttribute("tabindex", "-1");
    ref.current.focus();
    expect(h1).toHaveFocus();
  });

  it("puts a note beside the title, after it", () => {
    render(<SheetTitle note="dim. 29 nov.">Progress</SheetTitle>);
    const note = screen.getByText("dim. 29 nov.");
    expect(note).toHaveClass("text-pen");
    expect(screen.getByRole("heading").compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("SheetHeading", () => {
  it("is a 25 px serif h2 by default, with a little space before its section", () => {
    const { container } = render(<SheetHeading>Marks</SheetHeading>);
    const h2 = screen.getByRole("heading", { level: 2, name: "Marks" });
    expect(h2).toHaveClass("font-editorial", "text-[25px]", "m-0", "[overflow-wrap:anywhere]");
    expect(h2).not.toHaveClass("truncate");
    expect(container.firstChild).toHaveClass("mb-3");
  });

  it("wraps a long heading and lets the note drop beneath it, never wrapping the note itself", () => {
    render(<SheetHeading note="2 of 10">A very long heading</SheetHeading>);
    const note = screen.getByText("2 of 10");
    expect(note).toHaveClass("whitespace-nowrap");
    expect(note.parentElement).toHaveClass("flex-wrap");
  });

  it("takes another heading level", () => {
    render(<SheetHeading level={3}>Sub</SheetHeading>);
    expect(screen.getByRole("heading", { level: 3, name: "Sub" })).toBeInTheDocument();
  });

  it("puts a note beside the heading, outside it, so the heading's name stays its own", () => {
    render(<SheetHeading note="2 of 10">Marks</SheetHeading>);
    const heading = screen.getByRole("heading", { name: "Marks" });
    const note = screen.getByText("2 of 10");
    expect(heading).not.toContainElement(note);
    expect(heading.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("SheetGap", () => {
  it("is the space between two sections, hidden from assistive technology", () => {
    const { container } = render(<SheetGap />);
    expect(container.firstChild).toHaveAttribute("aria-hidden", "true");
    expect(container.firstChild).toBeEmptyDOMElement();
    expect(container.firstChild).toHaveClass("h-8", "md:h-10");
  });
});

describe("MarginNote", () => {
  it("shows the short form on phones and the full form from md, with a language", () => {
    const { container } = render(<MarginNote lang="fr" full="dimanche 29 nov." short="29/11" />);
    expect(container.firstChild).toHaveAttribute("lang", "fr");
    expect(screen.getByText("29/11")).toHaveClass("md:hidden");
    expect(screen.getByText("dimanche 29 nov.")).toHaveClass("hidden", "md:inline");
  });

  it("is written in red pen: small italic serif", () => {
    const { container } = render(<MarginNote full="à revoir" />);
    expect(container.firstChild).toHaveClass("text-pen", "italic", "font-editorial", "whitespace-nowrap");
  });

  it("renders only the full form without a short one", () => {
    const { container } = render(<MarginNote full="à revoir" />);
    expect(container.textContent).toBe("à revoir");
    expect(container.firstChild).not.toHaveAttribute("lang");
  });

  it("gives assistive technology its own reading when asked", () => {
    const { container } = render(<MarginNote full="2 of 10" short="2/10" srText="2 of 10 earned" />);
    const shown = screen.getByText("2 of 10").closest("[aria-hidden]");
    expect(shown).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByText("2 of 10 earned")).toHaveClass("sr-only");
    expect(container.querySelectorAll("[aria-hidden]")).toHaveLength(1);
  });
});

describe("SHEET_FOCUS", () => {
  it("is the 2 px accent focus ring with a 2 px offset in the sheet's colour", () => {
    for (const c of [
      "focus-visible:outline-hidden",
      "focus-visible:ring-2",
      "focus-visible:ring-accent",
      "focus-visible:ring-offset-2",
      "focus-visible:ring-offset-sheet",
    ]) {
      expect(SHEET_FOCUS.split(" ")).toContain(c);
    }
  });
});
