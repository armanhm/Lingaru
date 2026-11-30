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

  it("puts the rank in the margin note and every row on one 32 px line", () => {
    render(<RuledList rows={ROWS} label="This week" />);
    const item = screen.getAllByRole("listitem")[0];
    expect(item.style.minHeight).toBe("32px");
    expect(within(item).getByText("1")).toHaveClass("text-pen");
  });

  it("marks the self row in accent-strong semibold, with a text cue", () => {
    render(<RuledList rows={ROWS} label="This week" selfLabel="you" />);
    const [first, self] = screen.getAllByRole("listitem");
    expect(self).toHaveTextContent("Arman (you)");
    expect(self.lastChild.firstChild).toHaveClass("text-accent-strong", "font-semibold");
    expect(first.lastChild.firstChild).not.toHaveClass("font-semibold");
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
