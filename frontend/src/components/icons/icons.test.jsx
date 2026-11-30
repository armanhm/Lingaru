import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { TodayIcon } from "./index";

describe("icons", () => {
  it("renders a decorative pen-line svg with its one red stroke", () => {
    const { container } = render(<TodayIcon />);
    const svg = container.querySelector("svg");
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).toHaveAttribute("stroke-width", "1.5");
    expect(svg).toHaveAttribute("width", "20");
    expect(svg.querySelectorAll('[stroke="var(--pp-pen)"]')).toHaveLength(1);
  });

  it("is an image named by its title when given one", () => {
    render(<TodayIcon title="Today" />);
    const img = screen.getByRole("img", { name: "Today" });
    expect(img).not.toHaveAttribute("aria-hidden");
  });

  it("draws in a single colour when mono", () => {
    const { container } = render(<TodayIcon mono size={24} className="text-accent" />);
    const svg = container.querySelector("svg");
    expect(svg.querySelectorAll('[stroke="var(--pp-pen)"]')).toHaveLength(0);
    expect(svg).toHaveAttribute("width", "24");
    expect(svg).toHaveClass("text-accent");
  });
});
