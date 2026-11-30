import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { Sheet, SheetLine, SheetBlock } from "./Sheet";

const css = readFileSync("src/index.css", "utf8");

describe("Sheet", () => {
  it("is the ruled surface and sets the margin variable (88 px, 54 px below md)", () => {
    const { container } = render(<Sheet>content</Sheet>);
    const sheet = container.firstChild;
    expect(sheet).toHaveClass("sheet-ruling", "min-h-full");
    expect(sheet).toHaveClass("[--sheet-margin:54px]", "md:[--sheet-margin:88px]");
  });

  it("draws the ruling from the tokens, with the margin at --sheet-margin", () => {
    const rule = css.match(/\.sheet-ruling\s*{[^}]*}/)[0];
    expect(rule).toContain("var(--pp-sheet)");
    for (const v of ["--pp-pen", "--pp-rule", "--pp-rule-soft", "--sheet-margin"]) {
      expect(rule).toContain(v);
    }
  });

  it("gives links and buttons on a line a 44 px hit area that does not change the layout", () => {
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
  it("renders the note before the content, both in one row", () => {
    render(<SheetLine note="2 of 10">Marks</SheetLine>);
    const note = screen.getByText("2 of 10");
    const text = screen.getByText("Marks");
    expect(note.tagName).toBe("SPAN");
    expect(note).toHaveClass("text-pen");
    expect(note.parentElement).toBe(text.parentElement);
    expect(note.compareDocumentPosition(text) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("ends a note that does not fit in an ellipsis", () => {
    render(<SheetLine note="mer. 30 sept.">Marks</SheetLine>);
    expect(screen.getByText("mer. 30 sept.")).toHaveClass("overflow-hidden", "whitespace-nowrap", "text-ellipsis");
  });

  it("does not hide the note from assistive technology", () => {
    render(<SheetLine note="2 of 10">Marks</SheetLine>);
    expect(screen.getByText("2 of 10")).not.toHaveAttribute("aria-hidden");
  });

  it("is one 32 px line by default and lines * 32 px otherwise", () => {
    const { container, rerender } = render(<SheetLine>one</SheetLine>);
    expect(container.firstChild.style.minHeight).toBe("32px");
    expect(container.firstChild).toHaveClass("leading-8");
    rerender(<SheetLine lines={2}>two</SheetLine>);
    expect(container.firstChild.style.minHeight).toBe("64px");
  });

  it("keeps the margin cell when there is no note, so the content stays in its column", () => {
    const { container } = render(<SheetLine>Marks</SheetLine>);
    expect(container.firstChild.children).toHaveLength(2);
    expect(container.firstChild.firstChild).toBeEmptyDOMElement();
    expect(container.firstChild).toHaveClass("grid-cols-[var(--sheet-margin)_1fr]");
  });

  it("starts the text 18 px right of the margin (12 px below md) and lets it shrink", () => {
    render(<SheetLine>Marks</SheetLine>);
    expect(screen.getByText("Marks")).toHaveClass("min-w-0", "pl-3", "md:pl-[18px]");
  });

  it("keeps the text column at most 920 px wide from its left edge, padding aside", () => {
    render(<SheetLine>Marks</SheetLine>);
    // 920 px of text plus the column's own padding (12 + 14 px, 18 + 24 px from md).
    expect(screen.getByText("Marks")).toHaveClass("max-w-[946px]", "md:max-w-[962px]");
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
  it("places non-text content in the text column and reserves lines * 32 px", () => {
    const { container } = render(<SheetBlock lines={3}>block</SheetBlock>);
    expect(container.firstChild.style.minHeight).toBe("96px");
    expect(container.firstChild).toHaveClass(
      "pl-[calc(var(--sheet-margin)+12px)]",
      "md:pl-[calc(var(--sheet-margin)+18px)]",
    );
  });

  it("keeps its content at most 920 px wide from the text column's left edge", () => {
    const { container } = render(<SheetBlock>block</SheetBlock>);
    expect(container.firstChild).toHaveClass(
      "max-w-[calc(var(--sheet-margin)+946px)]",
      "md:max-w-[calc(var(--sheet-margin)+962px)]",
    );
  });
});
