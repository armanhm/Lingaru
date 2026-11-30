import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { RuledList } from "./RuledList";

const ROWS = [
  { rank: 1, name: "Camille", value: "2 340 XP" },
  { rank: 2, name: "Arman", value: "1 240 XP", isSelf: true },
  { rank: 3, name: "Jules", value: "980 XP" },
];

describe("RuledList", () => {
  it("is an ordered list named by label with one item per row", () => {
    render(<RuledList rows={ROWS} label="This week" />);
    const list = screen.getByRole("list", { name: "This week" });
    expect(list.tagName).toBe("OL");
    // Safari drops list semantics when list styling is removed.
    expect(list).toHaveAttribute("role", "list");
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
  });

  it("starts each row with its rank as a note in red pen, before the name", () => {
    render(<RuledList rows={ROWS} label="This week" />);
    const item = screen.getAllByRole("listitem")[0];
    const rank = within(item).getByText("1");
    expect(rank).toHaveClass("text-pen", "italic", "font-editorial");
    expect(rank.compareDocumentPosition(within(item).getByText("Camille")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("lines the notes up in one column shared by every row", () => {
    render(<RuledList rows={ROWS} label="This week" />);
    const list = screen.getByRole("list");
    expect(list).toHaveClass("grid", "grid-cols-[auto_minmax(0,1fr)]");
    for (const item of within(list).getAllByRole("listitem")) {
      expect(item).toHaveClass("grid-cols-subgrid", "col-span-2", "items-baseline");
    }
  });

  it("has no note column when no row has a rank", () => {
    render(<RuledList rows={[{ name: "Dictation", value: "+15 XP" }]} label="x" />);
    const list = screen.getByRole("list");
    expect(list).toHaveClass("grid-cols-[minmax(0,1fr)]");
    expect(screen.getByRole("listitem").querySelector(".text-pen")).toBeNull();
  });

  it("marks the self row's name in accent-strong semibold, with a text cue, and leaves the value in plain ink", () => {
    render(<RuledList rows={ROWS} label="This week" selfLabel="you" />);
    const [first, self] = screen.getAllByRole("listitem");
    expect(self).toHaveTextContent("Arman (you)");
    const who = within(self).getByText("Arman").parentElement;
    expect(who).toHaveClass("text-accent-strong", "font-semibold");
    const value = within(self).getByText("1 240 XP");
    expect(value).not.toHaveClass("font-semibold");
    expect(value.closest(".text-accent-strong")).toBeNull();
    expect(within(first).getByText("Camille").parentElement).not.toHaveClass("font-semibold");
  });

  it("truncates a long self name before \"(you)\", which always stays visible", () => {
    const name = "abcdefghijklmnopqrstuvwxyz1234";
    render(<RuledList rows={[{ rank: 37, name, value: "1 720 XP", isSelf: true }]} label="x" selfLabel="you" />);
    const nameEl = screen.getByText(name);
    expect(nameEl).toHaveClass("min-w-0", "truncate");
    const you = screen.getByText("(you)", { exact: false });
    expect(you).toHaveClass("shrink-0", "whitespace-pre");
    expect(you).not.toBe(nameEl);
    expect(nameEl.parentElement).toHaveClass("min-w-0");
  });

  it("draws the leader as decoration in pencil, and the value in tabular figures", () => {
    render(<RuledList rows={ROWS} label="This week" />);
    const item = screen.getAllByRole("listitem")[0];
    const leader = item.querySelector("[aria-hidden='true']");
    expect(leader).toHaveClass("border-dotted", "border-pencil");
    expect(within(item).getByText("2 340 XP")).toHaveClass("tabular-nums");
  });

  it("truncates a 30-character name instead of pushing the value out", () => {
    const name = "Marie-Charlotte de Montmorency";
    expect(name).toHaveLength(30);
    render(<RuledList rows={[{ rank: 4, name, value: "12 345 XP" }]} label="x" />);
    expect(screen.getByText(name)).toHaveClass("min-w-0", "truncate");
    expect(screen.getByText("12 345 XP")).toHaveClass("shrink-0", "whitespace-nowrap");
  });
});
