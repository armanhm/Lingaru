import { describe, it, expect, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { render, screen } from "@testing-library/react";
import { FilterChips } from "./FilterChips";

const options = [
  { key: "a", label: "Un" },
  { key: "b", label: "Deux", lang: "fr" },
];

describe("FilterChips", () => {
  it("is a labelled group of pressed-state buttons, 44 px tall, with no transition", async () => {
    const onChange = vi.fn();
    render(<FilterChips label="Levels" options={options} value="a" onChange={onChange} />);
    expect(screen.getByRole("group", { name: "Levels" })).toBeInTheDocument();
    const one = screen.getByRole("button", { name: "Un" });
    const two = screen.getByRole("button", { name: "Deux" });
    expect(one).toHaveAttribute("aria-pressed", "true");
    expect(two).toHaveAttribute("aria-pressed", "false");
    expect(two).toHaveAttribute("lang", "fr");
    for (const b of [one, two]) {
      expect(b).toHaveClass("min-h-11");
      expect(b.className).not.toMatch(/transition|duration-|animate/);
    }
    await userEvent.setup().click(two);
    expect(onChange).toHaveBeenCalledWith("b");
  });

  it("wraps by default, and stays on one line with wrap={false}", () => {
    const { rerender } = render(<FilterChips label="Levels" options={options} value="a" onChange={() => {}} />);
    const group = screen.getByRole("group", { name: "Levels" });
    expect(group).toHaveClass("flex-wrap");
    expect(group).not.toHaveClass("flex-nowrap");
    rerender(<FilterChips label="Levels" options={options} value="a" onChange={() => {}} wrap={false} />);
    expect(group).toHaveClass("flex-nowrap");
    expect(group).not.toHaveClass("flex-wrap");
  });

  it("on the sky, chips are glass with fg text and the pressed one solid accent", () => {
    render(<FilterChips label="Levels" options={options} value="a" onChange={() => {}} surface="sky" />);
    const one = screen.getByRole("button", { name: "Un" });
    const two = screen.getByRole("button", { name: "Deux" });
    expect(one).toHaveClass("bg-accent", "text-on-accent", "focus-visible:ring-offset-canvas");
    expect(two).toHaveClass("glass", "text-fg");
    for (const b of [one, two]) expect(b.className).not.toMatch(/text-fg-2|text-accent-strong|bg-accent\/10/);
  });

  it("shows an option's quiet count and takes its full name when given", () => {
    render(
      <FilterChips
        label="Categories"
        options={[{ key: "t", label: "Tenses", meta: "2/4", name: "Tenses, 2 of 4 mastered" }, ...options]}
        value="t"
        onChange={() => {}}
      />,
    );
    expect(screen.getByRole("button", { name: "Tenses, 2 of 4 mastered" })).toHaveTextContent("Tenses2/4");
    expect(screen.getByRole("button", { name: "Un" })).not.toHaveAttribute("aria-label");
  });

  it("has a text-tab variant that keeps the same rules", () => {
    render(<FilterChips label="Topics" options={options} value="b" onChange={() => {}} variant="tabs" surface="newsprint" />);
    const two = screen.getByRole("button", { name: "Deux" });
    expect(two).toHaveAttribute("aria-pressed", "true");
    expect(two).toHaveClass("min-h-11", "border-fg");
    expect(two.className).not.toMatch(/transition/);
  });
});
