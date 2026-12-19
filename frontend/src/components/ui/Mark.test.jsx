import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Mark } from "./Mark";

describe("Mark", () => {
  it("earned: draws the pen loop around the word and reads as name then detail", () => {
    const { container } = render(
      <Mark word="20/20" name="Perfect score" detail="earned 21 November" earned />,
    );
    expect(container.firstChild).toHaveTextContent("Perfect score, earned 21 November");
    const word = screen.getByText("20/20");
    expect(word.closest("svg")).toHaveAttribute("aria-hidden", "true");
    const path = container.querySelector("svg path");
    expect(path).toHaveAttribute("stroke-width", "1.8");
    expect(path).toHaveAttribute("stroke-linecap", "round");
    expect(path.getAttribute("class")).toContain("stroke-pen");
  });

  it("uses the one fixed curve of the reference mark", () => {
    const { container } = render(<Mark word="Vu" name="First quiz" detail="12 Nov." earned />);
    expect(container.querySelector("svg path").getAttribute("d")).toBe(
      "M9 34C6 18 18 6 33 6c15 0 25 11 23 26-2 15-14 25-28 24C16 55 8 47 9 36",
    );
  });

  it("not earned: a dashed pencil circle, no word, the progress as detail", () => {
    const { container } = render(
      <Mark word="7 j." name="Week warrior" detail="4 of 7 days" earned={false} />,
    );
    expect(screen.queryByText("7 j.")).toBeNull();
    expect(container.querySelector("svg text")).toBeNull();
    const circle = container.querySelector("svg circle");
    expect(circle).toHaveAttribute("stroke-dasharray", "3 5");
    expect(circle.getAttribute("class")).toContain("stroke-pencil");
    expect(container.firstChild).toHaveTextContent("Week warrior, 4 of 7 days");
    expect(screen.getByText("Week warrior")).toHaveClass("text-fg-2");
  });

  it("steps the word down when it is longer than three characters", () => {
    const { rerender } = render(<Mark word="TB" name="n" detail="d" earned />);
    expect(screen.getByText("TB").getAttribute("font-size")).toBe("25");
    rerender(<Mark word="7 j." name="n" detail="d" earned />);
    expect(screen.getByText("7 j.").getAttribute("font-size")).toBe("17");
    rerender(<Mark word="Oral" name="n" detail="d" earned />);
    expect(screen.getByText("Oral").getAttribute("font-size")).toBe("17");
    // Five wide characters step down again, to stay inside the loop.
    rerender(<Mark word="20/20" name="n" detail="d" earned />);
    expect(screen.getByText("20/20").getAttribute("font-size")).toBe("13");
  });

  it("keeps the two streak marks one size: spaces and full stops are not wide", () => {
    const { rerender } = render(<Mark word="7 j." name="n" detail="d" earned />);
    expect(screen.getByText("7 j.").getAttribute("font-size")).toBe("17");
    rerender(<Mark word="30 j." name="n" detail="d" earned />);
    expect(screen.getByText("30 j.").getAttribute("font-size")).toBe("17");
    expect(screen.getByText("30 j.").getAttribute("y")).toBe("38");
  });

  it("is 128 px tall, with a 62 px drawing (54 px below md)", () => {
    const { container } = render(<Mark word="TB" name="n" detail="d" earned />);
    expect(container.firstChild).toHaveClass("h-32");
    expect(container.querySelector("svg")).toHaveClass("size-[54px]", "md:size-[62px]");
  });

  it("takes the word's serif from the app's serif font class", () => {
    render(<Mark word="TB" name="n" detail="d" earned />);
    const word = screen.getByText("TB");
    expect(word.getAttribute("class")).toContain("font-editorial");
    expect(word).not.toHaveAttribute("font-family");
  });

  it("keeps a long name on one line and a long detail to two", () => {
    render(<Mark word="TB" name="Conversationalist of the year" detail="3 of 10 talks" earned />);
    expect(screen.getByText("Conversationalist of the year")).toHaveClass("truncate");
    expect(screen.getByText("3 of 10 talks")).toHaveClass("line-clamp-2");
  });
});
