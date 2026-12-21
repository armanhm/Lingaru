import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { ShortOnPhone } from "./ShortOnPhone";

describe("ShortOnPhone", () => {
  it("shows the short text below md and the full text from md", () => {
    render(<ShortOnPhone full="dim. 29 nov." short="29 nov." />);
    expect(screen.getByText("29 nov.")).toHaveClass("md:hidden");
    expect(screen.getByText("dim. 29 nov.")).toHaveClass("hidden", "md:inline");
  });

  it("renders the full text alone when there is no short form", () => {
    const { container } = render(<ShortOnPhone full="Level" />);
    expect(container.innerHTML).toBe("Level");
  });
});
