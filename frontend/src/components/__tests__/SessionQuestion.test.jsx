import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import i18n from "../../i18n";
import SessionQuestion from "../core/SessionQuestion";

beforeEach(async () => {
  await i18n.changeLanguage("en");
});

const item = (answer, over = {}) => ({
  id: "q1",
  kind: "mcq",
  prompt: "Quel est le bon article ?",
  options: ["le", "la"],
  answer,
  ...over,
});
const right = { given: "le", correct: true, expected: "le", explanation: "Soleil is masculine." };
const wrong = { given: "la", correct: false, expected: "le", explanation: "Soleil is masculine." };

const renderQuestion = (props) =>
  render(
    <ol>
      <SessionQuestion onAnswer={vi.fn()} {...props} />
    </ol>,
  );

describe("SessionQuestion motion", () => {
  it("draws the tick and unfolds the explanation for an answer given just now", () => {
    const { container } = renderQuestion({ item: item(right), justAnswered: true });
    const tick = container.querySelector("svg path");
    expect(tick).toHaveClass("motion-stroke");
    expect(screen.getByText("Soleil is masculine.").closest(".motion-unfold")).not.toBeNull();
  });

  it("strikes a wrong answer through with a drawn line for an answer given just now", () => {
    renderQuestion({ item: item(wrong), justAnswered: true });
    expect(screen.getByText("la", { selector: "s" })).toHaveClass("motion-strike", "text-err");
    expect(screen.getByText("Soleil is masculine.").closest(".motion-unfold")).not.toBeNull();
  });

  it("shows an answer stored before the page opened at once, with no motion", () => {
    for (const answer of [right, wrong]) {
      const { container, unmount } = renderQuestion({ item: item(answer) });
      expect(container.querySelector(".motion-stroke, .motion-strike, .motion-unfold")).toBeNull();
      expect(screen.getByText("Soleil is masculine.")).toBeInTheDocument();
      unmount();
    }
  });

  it("keeps the tick drawing the same as the check icon", () => {
    const { container } = renderQuestion({ item: item(right) });
    const svg = container.querySelector("svg");
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg.querySelector("path")).toHaveAttribute("d", "M5 12.5l4.5 4.5 9.5-10");
  });

  it("names the trap above its explanation", () => {
    renderQuestion({
      item: item({ ...wrong, trap_title: "actuellement means currently", explanation: "Actually is en fait." }),
      justAnswered: true,
    });
    const title = screen.getByText("actuellement means currently");
    const explanation = screen.getByText("Actually is en fait.");
    expect(title.compareDocumentPosition(explanation) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(title.closest(".motion-unfold")).not.toBeNull();
  });

});

describe("SessionQuestion languages", () => {
  it("marks mcq choices French only when the item says so", () => {
    const { unmount } = renderQuestion({ item: item(undefined, { lang: "fr" }) });
    expect(screen.getByRole("button", { name: "le" }).querySelector("[lang]")).toHaveAttribute("lang", "fr");
    unmount();
    renderQuestion({ item: item(undefined, { prompt: "What does 'chambre' mean?", options: ["room", "key"] }) });
    const choice = screen.getByRole("button", { name: "room" });
    expect(choice.closest("[lang]")).toBeNull();
    expect(choice.querySelector("[lang]")).toBeNull();
  });

  it("marks the given and the right answer with the item's language", () => {
    const { unmount } = renderQuestion({ item: item(wrong, { lang: "fr" }) });
    expect(screen.getByText("la", { selector: "s" })).toHaveAttribute("lang", "fr");
    expect(screen.getByText("le")).toHaveAttribute("lang", "fr");
    unmount();
    const { container } = renderQuestion({
      item: item({ given: "key", correct: false, expected: "room", explanation: "" }, { options: ["room", "key"] }),
    });
    expect(screen.getByText("key", { selector: "s" })).not.toHaveAttribute("lang");
    expect(screen.getByText("room")).not.toHaveAttribute("lang");
    expect(container.querySelector("[lang]")).toBeNull();
  });
});

describe("SessionQuestion spelling", () => {
  const typed = (over) =>
    item(
      { given: "recois", correct: true, expected: "reçois", explanation: "Une cédille devant o.", ...over },
      { kind: "short", options: undefined },
    );
  const lineOf = (text) => screen.queryByText((_, node) => node.tagName === "P" && node.textContent === text);

  it("shows the right spelling under a right answer that missed its accents", async () => {
    const { container, unmount } = renderQuestion({ item: typed({ spelling: "reçois" }) });
    expect(screen.getByText("recois")).toBeInTheDocument();
    expect(lineOf("Good. With the accents: reçois.")).toBeInTheDocument();
    expect(container.querySelector("s")).toBeNull();
    unmount();
    await i18n.changeLanguage("fr");
    renderQuestion({ item: typed({ spelling: "reçois" }) });
    expect(lineOf("Bien. Avec les accents : reçois.")).toBeInTheDocument();
  });

  it("says nothing about accents without a spelling to show", () => {
    renderQuestion({ item: typed({ given: "reçois" }) });
    expect(screen.queryByText(/With the accents/)).toBeNull();
  });
});

describe("SessionQuestion, French signs", () => {
  const options = ["Tu viens ?", "Il dit : oui"];

  it("shows the choices with their signs, and sends the one picked as written", async () => {
    const onAnswer = vi.fn(() => Promise.resolve());
    renderQuestion({ item: item(null, { options, lang: "fr" }), onAnswer });
    const [first, second] = screen.getAllByRole("button");
    expect([first.textContent, second.textContent]).toEqual(["Tu viens\u00a0?", "Il dit\u00a0: oui"]);
    fireEvent.click(first);
    await waitFor(() => expect(onAnswer).toHaveBeenCalledWith(expect.objectContaining({ id: "q1" }), "Tu viens ?"));
  });

  it("shows the answers with theirs", () => {
    renderQuestion({ item: item({ given: options[0], correct: false, expected: options[1] }, { options, lang: "fr" }) });
    expect(screen.getByText(options[0]).textContent).toBe("Tu viens\u00a0?");
    expect(screen.getByText(options[1]).textContent).toBe("Il dit\u00a0: oui");
  });

  it("leaves choices of no named language as written", () => {
    renderQuestion({ item: item(null, { options }) });
    expect(screen.getByText(options[1]).textContent).toBe(options[1]);
  });
});
