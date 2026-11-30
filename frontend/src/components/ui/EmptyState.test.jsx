import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import EmptyState from "./EmptyState";
import { ProgressIcon } from "../icons";

describe("EmptyState", () => {
  it("defaults to a line icon, not an emoji", () => {
    const { container } = render(<EmptyState title="Nothing" />);
    expect(container.querySelector("svg")).toBeInTheDocument();
    expect(container.textContent).toBe("Nothing");
  });

  it("still renders a string icon", () => {
    const { container } = render(<EmptyState icon="🎉" title="Done" />);
    expect(container.textContent).toContain("🎉");
  });
});

describe("EmptyState icon colour", () => {
  const Spy = ({ mono }) => <svg data-mono={String(Boolean(mono))} />;

  it.each(["success", "info", "warn"])("draws an icon component in one colour on the %s tone", (tone) => {
    const { container } = render(<EmptyState icon={Spy} tone={tone} title="t" />);
    expect(container.querySelector("svg")).toHaveAttribute("data-mono", "true");
  });

  it("keeps the icon's own red on the neutral tone", () => {
    const { container } = render(<EmptyState icon={Spy} title="t" />);
    expect(container.querySelector("svg")).toHaveAttribute("data-mono", "false");
  });

  it("turns a pen stroke into the tone's colour on a real icon", () => {
    // ProgressIcon has a pen node, drawn with stroke="var(--pp-pen)" unless mono.
    const { container, rerender } = render(<EmptyState icon={ProgressIcon} title="t" />);
    expect(container.querySelector('[stroke="var(--pp-pen)"]')).not.toBeNull();
    rerender(<EmptyState icon={ProgressIcon} tone="success" title="t" />);
    expect(container.querySelector('[stroke="var(--pp-pen)"]')).toBeNull();
  });
});
