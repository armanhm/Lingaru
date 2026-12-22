import { describe, it, expect, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import { ExamReview } from "../ExamReview";

const row = (exerciseId, questionIndex, extra) => ({
  exercise_id: exerciseId,
  question_index: questionIndex,
  options: ["Lyon", "Paris", "Nice", "Lille"],
  explanation: "",
  ...extra,
});

// Three questions drawn of four: the fourth's exercise was deleted, so the
// review is shorter than max_score.
const RESULT = {
  score: 1,
  max_score: 4,
  percentage: 25.0,
  cefr_estimate: "A1",
  time_used_seconds: 754,
  xp_earned: 0,
  review: [
    row(701, 0, {
      prompt: "Où va le train ?",
      user_answer: "Lyon",
      correct_answer: "Lyon",
      is_correct: true,
      explanation: "L'annonce dit : le train pour Lyon.",
    }),
    row(701, 1, {
      prompt: "De quel quai part-il ?",
      user_answer: "",
      correct_answer: "Paris",
      is_correct: false,
    }),
    row(801, 0, {
      prompt: "Qui écrit le message ?",
      user_answer: "Nice",
      correct_answer: "Lille",
      is_correct: false,
    }),
  ],
  documents: [
    { exercise_id: 701, title: "À la gare", section: "CO", text_fr: "Le train pour Lyon partira du quai trois.", text_en: "" },
    { exercise_id: 801, title: "Un message", section: "CE", text_fr: "Salut Malik, je pars demain.", text_en: "Hi Malik, I leave tomorrow." },
  ],
};

describe("ExamReview", () => {
  afterEach(() => i18n.changeLanguage("en"));

  it("shows the score, the percentage, the estimated level and the time used", () => {
    i18n.changeLanguage("fr");
    render(<ExamReview result={RESULT} />);
    expect(screen.getByText("Score : 1 sur 4")).toBeInTheDocument();
    expect(screen.getByText("25 %")).toBeInTheDocument();
    expect(screen.getByText("Niveau estimé : A1")).toBeInTheDocument();
    expect(screen.getByText("Temps utilisé : 12 min 34 s")).toBeInTheDocument();
  });

  it("says under the score whether the timer ran and how many pauses there were", () => {
    i18n.changeLanguage("fr");
    const lines = [
      [{ timed: true, pause_count: 0 }, "Avec chrono, sans pause"],
      [{ timed: true, pause_count: 1 }, "Avec chrono, 1 pause"],
      [{ timed: true, pause_count: 3 }, "Avec chrono, 3 pauses"],
      [{ timed: false, pause_count: 2 }, "Sans chrono"],
    ];
    for (const [clock, line] of lines) {
      const { unmount } = render(<ExamReview result={{ ...RESULT, ...clock }} />);
      expect(screen.getByText(line)).toBeInTheDocument();
      unmount();
    }
  });

  it("says the clock line in English", () => {
    i18n.changeLanguage("en");
    const { rerender } = render(<ExamReview result={{ ...RESULT, timed: true, pause_count: 2 }} />);
    expect(screen.getByText("With timer, 2 pauses")).toBeInTheDocument();
    rerender(<ExamReview result={{ ...RESULT, timed: true, pause_count: 0 }} />);
    expect(screen.getByText("With timer, no pauses")).toBeInTheDocument();
    rerender(<ExamReview result={{ ...RESULT, timed: false, pause_count: 0 }} />);
    expect(screen.getByText("Without timer")).toBeInTheDocument();
  });

  it("shows no clock line for a result from before the clock", () => {
    i18n.changeLanguage("fr");
    render(<ExamReview result={RESULT} />);
    expect(screen.queryByText(/chrono/)).toBeNull();
  });

  it("marks the right answer with the word Bonne réponse and shows (aucune) for an unanswered question", () => {
    i18n.changeLanguage("fr");
    render(<ExamReview result={RESULT} />);
    const items = screen.getAllByRole("listitem");
    // One item per review row, never one per max_score.
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent("Juste");
    expect(items[0]).toHaveTextContent("Ta réponse : Lyon");
    expect(items[0]).toHaveTextContent("Bonne réponse : Lyon");
    expect(items[0]).toHaveTextContent("L'annonce dit : le train pour Lyon.");
    expect(items[1]).toHaveTextContent("Sans réponse");
    expect(items[1]).toHaveTextContent("Ta réponse : (aucune)");
    expect(items[1]).toHaveTextContent("Bonne réponse : Paris");
    expect(items[2]).toHaveTextContent("Faux");
    expect(items[2]).toHaveTextContent("Ta réponse : Nice");
    expect(items[2]).toHaveTextContent("Bonne réponse : Lille");
  });

  it("says Right answer in English", () => {
    i18n.changeLanguage("en");
    render(<ExamReview result={RESULT} />);
    const items = screen.getAllByRole("listitem");
    expect(items[2]).toHaveTextContent("Right answer: Lille");
    expect(items[1]).toHaveTextContent("Your answer: (none)");
  });

  it("puts each recording's transcript and each text in a closed disclosure under its questions", async () => {
    i18n.changeLanguage("fr");
    const { container } = render(<ExamReview result={RESULT} />);
    const groups = screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
    expect(groups).toEqual(["À la gare", "Un message"]);
    const disclosures = container.querySelectorAll("details");
    expect(disclosures).toHaveLength(2);
    disclosures.forEach((d) => expect(d).not.toHaveAttribute("open"));
    const transcript = screen.getByText("Transcription du document");
    await userEvent.click(transcript);
    expect(disclosures[0]).toHaveAttribute("open");
    expect(within(disclosures[0]).getByText("Le train pour Lyon partira du quai trois.")).toBeVisible();
    expect(within(disclosures[1]).getByText("Texte du document")).toBeInTheDocument();
    expect(within(disclosures[1]).getByText("Hi Malik, I leave tomorrow.")).toBeInTheDocument();
  });
});
