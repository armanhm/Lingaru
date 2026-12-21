import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Card } from "./Card";
import { Button } from "./Button";
import { Badge } from "./Badge";
import { Input } from "./Input";
import { FilterChips } from "./FilterChips";
import { FeedbackPanel } from "./FeedbackPanel";
import { readFileSync } from "node:fs";

const css = readFileSync("src/index.css", "utf8");

describe("glass kit", () => {
  it("Card renders as a glass panel", () => {
    render(<Card data-testid="c">x</Card>);
    expect(screen.getByTestId("c")).toHaveClass("glass", "rounded-lg");
  });

  it("Button is fully rounded", () => {
    render(<Button>go</Button>);
    expect(screen.getByRole("button", { name: "go" })).toHaveClass("rounded-full");
  });

  it("Badge, chips and inputs take their role radius", () => {
    render(
      <>
        <Badge data-testid="b">b</Badge>
        <Input aria-label="in" />
        <FilterChips label="f" options={[{ key: "a", label: "A" }]} value="a" onChange={() => {}} />
        <FeedbackPanel data-testid="f" title="t" />
      </>,
    );
    expect(screen.getByTestId("b")).toHaveClass("rounded-full");
    expect(screen.getByLabelText("in")).toHaveClass("rounded-md");
    expect(screen.getByRole("button", { name: "A" })).toHaveClass("rounded-full");
    expect(screen.getByTestId("f")).toHaveClass("glass");
  });

  // The glass variant, for a field beside round controls (the dictionary
  // search): fully rounded, as tall as a button, one focus ring. The default
  // stays as it was for every other field.
  it("Input has an optional round glass variant; the default is unchanged", () => {
    render(
      <>
        <Input aria-label="plain" />
        <Input aria-label="round" variant="glass" />
      </>,
    );
    const plain = screen.getByLabelText("plain");
    expect(plain).toHaveClass("rounded-md", "min-h-11", "py-2", "focus-visible:ring-offset-2");
    expect(plain).not.toHaveAttribute("variant");
    const round = screen.getByLabelText("round");
    expect(round).toHaveClass("glass-control", "rounded-full", "h-11", "px-4", "focus-visible:ring-2");
    expect(round).not.toHaveClass("rounded-md");
    expect(round.className).not.toMatch(/ring-offset/);
    expect(round).not.toHaveAttribute("variant");
  });

  it("the CSS defines the three glass utilities", () => {
    for (const name of ["glass", "glass-sheet", "glass-control"]) {
      expect(css).toContain(`@utility ${name} `);
    }
    expect(css).toMatch(/-webkit-backdrop-filter:\s*blur\(var\(--glass-blur\)\)/);
  });

  it("the CSS has the solid fallbacks without blur", () => {
    const supports = css.match(/@supports not \(\(backdrop-filter: blur\(1px\)\) or \(-webkit-backdrop-filter: blur\(1px\)\)\) \{[\s\S]*?\n {2}\}/);
    const reduced = css.match(/@media \(prefers-reduced-transparency: reduce\) \{[\s\S]*?\n {2}\}/);
    for (const block of [supports, reduced]) {
      expect(block).not.toBeNull();
      expect(block[0]).toContain("var(--pp-card)");
      expect(block[0]).toMatch(/backdrop-filter:\s*none/);
    }
  });
});
