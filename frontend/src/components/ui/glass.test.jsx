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
