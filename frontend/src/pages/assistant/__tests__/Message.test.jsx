import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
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
