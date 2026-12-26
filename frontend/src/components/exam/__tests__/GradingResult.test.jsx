import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import i18n from "../../../i18n";
import { CRITERIA, GradingResult } from "../GradingResult";

const grading = { score: 14, max_score: 20, feedback_en: "Clear and well built.", feedback_fr: "Clair et bien construit." };

describe("GradingResult", () => {
  beforeEach(() => i18n.changeLanguage("fr"));
  afterEach(() => i18n.changeLanguage("en"));

  it("shows the English feedback by default, as practice does", () => {
    render(<GradingResult grading={grading} criteria={CRITERIA.EE} />);
    expect(screen.getByText("Clear and well built.")).toHaveAttribute("lang", "en");
    expect(screen.queryByText("Clair et bien construit.")).toBeNull();
  });

  it("shows the French feedback when asked, as French", () => {
    render(<GradingResult grading={grading} criteria={CRITERIA.EE} feedbackLang="fr" />);
    expect(screen.getByText("Clair et bien construit.")).toHaveAttribute("lang", "fr");
    expect(screen.queryByText("Clear and well built.")).toBeNull();
  });

  it("falls back on the English feedback when there is no French one", () => {
    render(<GradingResult grading={{ ...grading, feedback_fr: "" }} criteria={CRITERIA.EE} feedbackLang="fr" />);
    expect(screen.getByText("Clear and well built.")).toHaveAttribute("lang", "en");
  });

  it("shows a grade whose texts came as lists", () => {
    const odd = { ...grading, feedback_fr: ["Bien.", "Continue."], corrected_text: ["Un texte."] };
    render(<GradingResult grading={odd} criteria={CRITERIA.EE} feedbackLang="fr" />);
    expect(screen.getByText("Bien.Continue.")).toBeInTheDocument();
    expect(screen.getByText("Un texte.")).toBeInTheDocument();
  });

  it("shows a note under the score", () => {
    render(<GradingResult grading={grading} criteria={CRITERIA.EE} scoreNote="Une note." />);
    expect(screen.getByText("Une note.")).toBeInTheDocument();
  });
});
