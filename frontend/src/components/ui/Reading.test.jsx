import { describe, it, expect, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { render, screen, waitFor } from "@testing-library/react";
import { Prose, Example, TranslationToggle, ReadingMarkdown, Formula } from "./Reading";
import AudioPlayButton from "../AudioPlayButton";

vi.mock("../../api/media", () => ({ generateTTS: vi.fn() }));

describe("Prose", () => {
  it("limits the measure to 70ch", () => {
    const { container } = render(<Prose>text</Prose>);
    expect(container.firstChild).toHaveClass("max-w-[70ch]");
    expect(container.firstChild).toHaveTextContent("text");
  });
});

describe("Example", () => {
  it("sets the other language on the translation, which comes after the text", () => {
    const { container } = render(<Example text="Bonjour" translation="Hello" lang="fr" />);
    const text = screen.getByText("Bonjour");
    const translation = screen.getByText("Hello");
    expect(text).toHaveAttribute("lang", "fr");
    expect(translation).toHaveAttribute("lang", "en");
    expect(container.firstChild).not.toHaveAttribute("lang");
    expect(text.compareDocumentPosition(translation) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(text).toHaveClass("text-accent-strong");
    expect(translation).toHaveClass("text-fg-2");
  });

  it("renders no translation element when it is empty", () => {
    const { container } = render(<Example text="Bonjour" translation="" lang="fr" />);
    expect(container.firstChild.children).toHaveLength(1);
  });
});

describe("TranslationToggle", () => {
  it("is closed by default and the summary follows the open state", async () => {
    const user = userEvent.setup();
    const { container } = render(<TranslationToggle>Hello</TranslationToggle>);
    const details = container.querySelector("details");
    expect(details.open).toBe(false);
    const summary = screen.getByText("Show the translation");
    expect(summary.tagName).toBe("SUMMARY");
    await user.click(summary);
    expect(details.open).toBe(true);
    expect(screen.getByText("Hide the translation")).toBeInTheDocument();
    await user.click(screen.getByText("Hide the translation"));
    expect(screen.getByText("Show the translation")).toBeInTheDocument();
  });
});

describe("ReadingMarkdown", () => {
  it("renders a GFM table with header cells", async () => {
    const md = "| a | b |\n| - | - |\n| 1 | 2 |\n";
    const { container } = render(<ReadingMarkdown>{md}</ReadingMarkdown>);
    await waitFor(() => expect(container.querySelector("table")).toBeInTheDocument());
    expect(container.querySelectorAll("th")).toHaveLength(2);
    expect(container.innerHTML).not.toMatch(/odd:|even:|striped/);
  });

  it("sets markdown headings at one level by default, so none is a second h1", async () => {
    const { container } = render(<ReadingMarkdown>{"# Un\n\n## Deux"}</ReadingMarkdown>);
    await waitFor(() => expect(container.querySelectorAll("h3")).toHaveLength(2));
    expect(container.querySelector("h1, h2")).toBeNull();
  });

  it("demoteHeadings moves each heading one level down, h6 staying h6, each visibly set", async () => {
    const md = "# Un\n\n## Deux\n\n###### Six";
    const { container } = render(<ReadingMarkdown demoteHeadings>{md}</ReadingMarkdown>);
    await waitFor(() => expect(container.querySelector("h2")).toHaveTextContent("Un"));
    expect(container.querySelector("h1")).toBeNull();
    expect(container.querySelector("h3")).toHaveTextContent("Deux");
    expect([...container.querySelectorAll("h6")].map((h) => h.textContent)).toEqual(["Six"]);
    for (const h of container.querySelectorAll("h2, h3, h6")) {
      expect(h.className).toMatch(/font-semibold/);
      expect(h.className).toMatch(/text-fg/);
    }
  });
});

describe("AudioPlayButton", () => {
  it("has an accessible name and draws no emoji", () => {
    const { container } = render(<AudioPlayButton text="Bonjour" />);
    const button = screen.getByRole("button", { name: /Bonjour/ });
    expect(button).toBeInTheDocument();
    expect(button.textContent).toBe("");
    expect(container.innerHTML).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });
});

describe("Formula", () => {
  it("wraps long tokens and never scrolls sideways", () => {
    render(<Formula>Subject + [me/te/lui/nous/vous/leur] + verb</Formula>);
    const pre = screen.getByText(/Subject/);
    expect(pre.tagName).toBe("PRE");
    expect(pre.className).not.toContain("overflow-x-auto");
    expect(pre.className).toContain("whitespace-pre-wrap");
    expect(pre.className).toContain("[overflow-wrap:anywhere]");
  });
});
