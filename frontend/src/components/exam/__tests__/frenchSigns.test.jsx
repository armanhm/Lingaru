import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { ExamReview } from "../ExamReview";
import { GradingResult } from "../GradingResult";
import { WritingTask } from "../WritingTask";

// Shown with a no-break space, so : ; ? ! and the marks of a quotation never
// stand alone on a line. The English texts are shown as written.
describe("French signs in the exam's texts", () => {
  it("a writing task and its documents", () => {
    const { container } = render(
      <WritingTask
        headingId="h"
        task={{ task_number: 3, prompt_fr: "Es-tu pour ?", documents: [{ title: "Pour ou contre ?", text: "Oui : « Bravo ! »" }] }}
      />,
    );
    const shown = [...container.querySelectorAll('[lang="fr"]')].map((el) => el.textContent);
    expect(shown).toEqual(["Es-tu pour\u00a0?", "Pour ou contre\u00a0?", "Oui\u00a0: «\u00a0Bravo\u00a0!\u00a0»"]);
  });

  it("the review's questions, answers and documents", () => {
    render(
      <ExamReview
        result={{
          review: [{ exercise_id: 1, prompt: "Où ?", user_answer: "Là !", correct_answer: "Ici !", is_correct: false }],
          documents: [{ exercise_id: 1, title: "Qui ?", section: "CE", text_fr: "Avis : fermé", text_en: "Notice : closed" }],
        }}
      />,
    );
    const page = document.body.textContent;
    for (const text of ["Où\u00a0?", "Là\u00a0!", "Ici\u00a0!", "Qui\u00a0?", "Avis\u00a0: fermé", "Notice : closed"]) {
      expect(page).toContain(text);
    }
  });

  it("the grader's French feedback and the corrected text, not its English one", () => {
    const grading = { score: 10, feedback_fr: "Bien : continue !", feedback_en: "Good : go on", corrected_text: "Ça va ?" };
    const { rerender } = render(<GradingResult grading={grading} criteria={[]} feedbackLang="fr" />);
    expect(screen.getByText("Bien : continue !").textContent).toBe("Bien\u00a0: continue\u00a0!");
    expect(screen.getByText("Ça va ?").textContent).toBe("Ça va\u00a0?");
    rerender(<GradingResult grading={grading} criteria={[]} />);
    expect(screen.getByText("Good : go on").textContent).toBe("Good : go on");
  });
});
