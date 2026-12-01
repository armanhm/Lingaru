import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { Shelf } from "./Shelf";

describe("Shelf", () => {
  it("is a list named by its label, with one item per child", () => {
    render(
      <Shelf label="Topics">
        <a href="/a">A</a>
        <a href="/b">B</a>
        <a href="/c">C</a>
      </Shelf>,
    );
    const list = screen.getByRole("list", { name: "Topics" });
    expect(list).toHaveAttribute("role", "list");
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(items[0]).toContainElement(screen.getByRole("link", { name: "A" }));
    expect(items[2]).toContainElement(screen.getByRole("link", { name: "C" }));
  });

  it("lays the covers out 2 across, then 3, 4, 5 and 6 as the shelf widens", () => {
    render(
      <Shelf label="Topics">
        <span>A</span>
      </Shelf>,
    );
    const list = screen.getByRole("list", { name: "Topics" });
    expect(list).toHaveClass("grid", "grid-cols-2", "@lg:grid-cols-3", "@2xl:grid-cols-4", "@4xl:grid-cols-5", "@5xl:grid-cols-6");
    expect(list.parentElement).toHaveClass("@container");
  });

  it("skips empty children", () => {
    render(
      <Shelf label="Topics">
        <span>A</span>
        {null}
        {false}
      </Shelf>,
    );
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });
});
