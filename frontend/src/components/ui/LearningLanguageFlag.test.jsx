import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { LearningLanguageFlag } from "./LearningLanguageFlag";
import en from "../../locales/en.json";

describe("LearningLanguageFlag", () => {
  it("shows the upper-case code named by the language", () => {
    render(<LearningLanguageFlag language="en" />);
    expect(screen.getByLabelText(en.languages.en)).toHaveTextContent("EN");
  });

  it("falls back to the code for an unknown language", () => {
    render(<LearningLanguageFlag language="de" />);
    expect(screen.getByLabelText("de")).toHaveTextContent("DE");
  });

  it("renders nothing without a language", () => {
    const { container } = render(<LearningLanguageFlag language={undefined} />);
    expect(container).toBeEmptyDOMElement();
  });
});
