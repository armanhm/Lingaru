import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { Label } from "./Label";

const ITEMS = [
  { caption: "Total XP", value: "1 240", detail: "this week 90" },
  { caption: "Streak", value: "6", detail: "longest 14" },
  { caption: "Level", value: "Apprenti", detail: "next at 1 500" },
];

afterEach(() => vi.restoreAllMocks());

describe("Label", () => {
  it("is a description list with one dt/dd pair per item", () => {
    const { container } = render(<Label items={ITEMS} />);
    expect(container.querySelector("dl")).not.toBeNull();
    expect(container.querySelectorAll("dt")).toHaveLength(3);
    expect(container.querySelectorAll("dd")).toHaveLength(3);
    expect(screen.getByText("Total XP").tagName).toBe("DT");
    expect(screen.getByText("1 240").closest("dd")).toHaveTextContent("this week 90");
  });

  it("renders nothing for no items", () => {
    const { container } = render(<Label items={[]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("ignores a fourth item and says so in development", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const { container } = render(<Label items={[...ITEMS, { caption: "Extra", value: "9" }]} />);
    expect(container.querySelectorAll("dt")).toHaveLength(3);
    expect(screen.queryByText("Extra")).toBeNull();
    expect(error).toHaveBeenCalledOnce();
  });

  it("is three lines (96 px) tall, with a double accent frame and rule dividers", () => {
    const { container } = render(<Label items={ITEMS} />);
    const frame = container.firstChild;
    expect(frame).toHaveClass("h-24", "border-accent", "outline-accent", "bg-card");
    expect(container.querySelectorAll("dl > div")[1]).toHaveClass("border-rule");
    expect(container.querySelectorAll("dl > div")[0]).toHaveClass("border-l-0");
  });

  it("serifs the value in accent-strong and hides the detail below md", () => {
    render(<Label items={ITEMS} />);
    expect(screen.getByText("1 240")).toHaveClass("font-editorial", "text-accent-strong");
    expect(screen.getByText("this week 90")).toHaveClass("hidden", "md:block");
  });

  it("truncates a 30-character caption and a five-digit value inside their cell", () => {
    const caption = "Experience points gained so fa";
    expect(caption).toHaveLength(30);
    render(<Label items={[{ caption, value: "12 345 XP" }]} />);
    const dt = screen.getByText(caption);
    expect(dt).toHaveClass("truncate");
    expect(dt.parentElement).toHaveClass("min-w-0", "overflow-hidden");
    expect(screen.getByText("12 345 XP")).toHaveClass("truncate", "whitespace-nowrap");
  });
});
