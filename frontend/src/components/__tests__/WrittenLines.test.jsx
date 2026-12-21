import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import WrittenLines from "../core/WrittenLines";

const lines = ["Read 8 articles", "Chose 3 of your mistakes", "Added a trap"];

describe("WrittenLines", () => {
  it("writes each line in with the pen, one after another, when it plays", () => {
    render(<WrittenLines lines={lines} play />);
    const items = screen.getAllByRole("listitem");
    expect(items.map((li) => li.textContent)).toEqual(lines);
    items.forEach((li, i) => {
      expect(li).toHaveClass("motion-pen");
      expect(li.style.getPropertyValue("--motion-delay")).toBe(`${i * 90}ms`);
    });
  });

  it("takes its own stagger", () => {
    render(<WrittenLines lines={lines} play stagger={120} />);
    const delays = screen.getAllByRole("listitem").map((li) => li.style.getPropertyValue("--motion-delay"));
    expect(delays).toEqual(["0ms", "120ms", "240ms"]);
  });

  it("shows the lines plainly when it does not play", () => {
    render(<WrittenLines lines={lines} play={false} />);
    for (const li of screen.getAllByRole("listitem")) {
      expect(li.className).not.toMatch(/motion-/);
      expect(li.style.getPropertyValue("--motion-delay")).toBe("");
    }
  });
});
