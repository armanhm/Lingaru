import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import * as icons from "./index";
import * as defs from "./defs";

const { TodayIcon } = icons;

describe("icons", () => {
  it("renders a decorative pen-line svg with its one red stroke", () => {
    const { container } = render(<TodayIcon />);
    const svg = container.querySelector("svg");
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).toHaveAttribute("stroke-width", "1.5");
    expect(svg).toHaveAttribute("width", "20");
    expect(svg.querySelectorAll('[stroke="var(--pp-pen)"]')).toHaveLength(1);
  });

  it("draws the house with one red stroke, the door", () => {
    const { container } = render(<icons.HomeIcon />);
    expect(container.querySelectorAll('[stroke="var(--pp-pen)"]')).toHaveLength(1);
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

  it("passes other props to the svg", () => {
    const onClick = vi.fn();
    render(<TodayIcon data-testid="today" onClick={onClick} />);
    fireEvent.click(screen.getByTestId("today"));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("wires each drawing to exactly one component, named after it", () => {
    const components = Object.entries(icons);
    expect(components).toHaveLength(39);
    expect(Object.keys(defs)).toHaveLength(39);
    for (const [exportName, Component] of components) {
      const drawing = Object.keys(defs).find((key) => defs[key] === Component.nodes);
      expect(drawing, exportName).toBeDefined();
      expect(exportName).toBe(`${drawing[0].toUpperCase()}${drawing.slice(1)}Icon`);
      expect(Component.displayName).toBe(exportName);
    }
  });

  it("has the icons of the learning pages", () => {
    for (const name of ["VocabularyIcon", "TextIcon", "VideoIcon", "PracticeIcon", "PlayIcon", "CheckIcon", "HomeIcon"]) {
      expect(icons[name], name).toBeDefined();
      expect(icons[name].nodes, name).toBe(defs[`${name[0].toLowerCase()}${name.slice(1, -4)}`]);
    }
  });
});
