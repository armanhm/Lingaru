import { describe, it, expect, vi, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import i18n from "../../../i18n";
import en from "../../../locales/en.json";
import { AssistantMessage } from "../Message";

/*
 * The learner's bubble underlines each corrected part wherever it sits in
 * the text and however it is capitalised. Made-up messages only.
 */

const underlined = (container) =>
  [...container.querySelectorAll("[data-bubble] .underline-wavy")].map((el) => el.textContent);

const renderLearner = (content, issues) =>
  render(<AssistantMessage msg={{ id: 1, role: "user", content, issues }} />);

describe("AssistantMessage: the wavy underline", () => {
  it("underlines a correction that sits before an earlier one in the list", () => {
    const { container } = renderLearner("Hier je suis allé au marché et je achète du pain.", [
      { id: 1, from: "je achète", to: "j'ai acheté", note: "Elision and tense." },
      { id: 2, from: "je suis allé", to: "je suis allée", note: "Agreement." },
    ]);
    expect(underlined(container)).toEqual(["je suis allé", "je achète"]);
  });

  it("finds a correction whatever its capitals and keeps the learner's own spelling", () => {
    const { container } = renderLearner("Je achète une baguette.", [
      { id: 1, from: "je achète", to: "J'achète", note: "Before a vowel, je becomes j'." },
    ]);
    expect(underlined(container)).toEqual(["Je achète"]);
    expect(container.querySelector("[data-bubble]")).toHaveTextContent("Je achète une baguette.");
  });

  it("skips a correction that overlaps one already underlined", () => {
    const { container } = renderLearner("Je achète un pomme.", [
      { id: 1, from: "un pomme", to: "une pomme", note: "Pomme is feminine." },
      { id: 2, from: "achète un", to: "achète une", note: "Same fix." },
    ]);
    expect(underlined(container)).toEqual(["un pomme"]);
    expect(container.querySelector("[data-bubble]")).toHaveTextContent("Je achète un pomme.");
  });
});

describe("AssistantMessage: a card that breaks", () => {
  const quiet = () => vi.spyOn(console, "error").mockImplementation(() => {});

  it("leaves the text of the reply readable", () => {
    const spy = quiet();
    const blocks = [{ type: "expression", fr: { text: "x" }, en: "x" }];
    render(<AssistantMessage msg={{ id: 1, role: "assistant", content: "Voici une expression.", blocks }} />);
    expect(screen.getByText("Voici une expression.")).toBeInTheDocument();
    expect(screen.getByText(en.common.cardError)).toBeInTheDocument();
    spy.mockRestore();
  });

  it("does so for a quiz written in the text too", () => {
    const spy = quiet();
    const quiz = { questions: [{ question: "Un ou une ?", options: [{ text: "un" }, { text: "une" }], correct: 0 }] };
    const content = `Avant le quiz.\n\n\`\`\`quiz\n${JSON.stringify(quiz)}\n\`\`\`\n\nAprès le quiz.`;
    render(<AssistantMessage msg={{ id: 1, role: "assistant", content }} />);
    expect(screen.getByText("Avant le quiz.")).toBeInTheDocument();
    expect(screen.getByText("Après le quiz.")).toBeInTheDocument();
    expect(screen.getByText(en.common.cardError)).toBeInTheDocument();
    spy.mockRestore();
  });
});

describe("AssistantMessage: a stored picture message", () => {
  afterEach(() => act(() => i18n.changeLanguage("en")));

  it.each([
    ["en", "[Image uploaded] What is this?", "[Image uploaded] What is this?"],
    ["fr", "[Image uploaded] C'est quoi ?", "[Image envoyée] C'est quoi ?"],
    ["fr", "[Image uploaded for analysis]", "[Image envoyée pour analyse]"],
    ["fr", "Voici [Image uploaded] deux fois", "Voici [Image uploaded] deux fois"],
  ])("in %s: %s", async (language, content, shown) => {
    await act(() => i18n.changeLanguage(language));
    const { container } = renderLearner(content);
    expect(container.querySelector("[data-bubble]")).toHaveTextContent(shown);
  });
});
