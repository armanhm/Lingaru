import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import i18n from "../../../i18n";
import { ExamTimer } from "../ExamTimer";

describe("ExamTimer", () => {
  beforeEach(() => i18n.changeLanguage("fr"));
  afterEach(() => i18n.changeLanguage("en"));

  it("shows mm:ss under its label", () => {
    render(<ExamTimer secondsLeft={90} />);
    expect(screen.getByRole("timer")).toHaveTextContent("01:30");
    expect(screen.getByText("Temps restant")).toBeInTheDocument();
  });

  it("has a plain border while time is fine", () => {
    render(<ExamTimer secondsLeft={900} />);
    const cls = screen.getByRole("timer").className;
    expect(cls).toContain("border-exam-line");
    expect(cls).toContain("border-2");
  });

  it("shows nothing before the clock has started", () => {
    const { container } = render(<ExamTimer secondsLeft={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("names the warn state in words and class at 299 s", () => {
    render(<ExamTimer secondsLeft={299} />);
    const timer = screen.getByRole("timer");
    expect(timer).toHaveTextContent("Moins de 5 minutes");
    expect(timer.className).toContain("text-exam-warn");
    expect(timer.className).toContain("border-exam-warn");
  });

  it("names the bad state in words and class at 59 s", () => {
    render(<ExamTimer secondsLeft={59} />);
    const timer = screen.getByRole("timer");
    expect(timer).toHaveTextContent("Moins d'une minute");
    expect(timer.className).toContain("text-exam-bad");
    expect(timer.className).toContain("border-exam-bad");
  });

  it("announces nothing on first mount, even under 300 s", () => {
    render(<ExamTimer secondsLeft={120} />);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("announces when the state changes, even if the second was skipped", () => {
    const { rerender } = render(<ExamTimer secondsLeft={330} />);
    const live = screen.getByRole("status");
    expect(live).toBeEmptyDOMElement();
    rerender(<ExamTimer secondsLeft={270} />);
    expect(live).toHaveTextContent("Moins de 5 minutes");
    rerender(<ExamTimer secondsLeft={200} />);
    expect(live).toHaveTextContent("Moins de 5 minutes");
    rerender(<ExamTimer secondsLeft={59} />);
    expect(live).toHaveTextContent("Moins d'une minute");
    rerender(<ExamTimer secondsLeft={30} />);
    expect(live).toHaveTextContent("Moins d'une minute");
  });

  it("does not repeat the warn text while it stays under 300 s", () => {
    const { rerender } = render(<ExamTimer secondsLeft={330} />);
    const live = screen.getByRole("status");
    rerender(<ExamTimer secondsLeft={270} />);
    const first = live.firstChild;
    rerender(<ExamTimer secondsLeft={269} />);
    expect(live.firstChild).toBe(first);
  });
});
