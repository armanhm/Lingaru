import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../../i18n";
import { WritingReview } from "../WritingReview";

const task = (n, extra = {}) => ({
  exercise_id: 300 + n,
  response_id: 1300 + n,
  task_number: n,
  title: `Sujet ${n}`,
  prompt_fr: "Vous écrivez à Lina.",
  documents: [],
  word_min: 60,
  word_max: 120,
  text: `Bonjour Lina,\nvoici le texte ${n}.`,
  word_count: 6,
  grading_status: "done",
  stalled: false,
  grading: {
    score: 10 + n,
    max_score: 20,
    grammar_score: 3,
    feedback_en: `Feedback ${n}`,
    feedback_fr: `Retour ${n}`,
  },
  ...extra,
});

const result = (extra = {}) => ({
  section: "EE",
  kind: "exam_full",
  status: "done",
  score: 12.3,
  max_score: 20,
  percentage: 61.5,
  cefr_estimate: "B1",
  time_used_seconds: 600,
  timed: true,
  pause_count: 1,
  tasks: [task(1), task(2), task(3)],
  xp_earned: 0,
  ...extra,
});

const pending = (n, extra = {}) => task(n, { grading_status: "pending", grading: null, ...extra });

const show = (data, onRetry = vi.fn()) =>
  render(
    <MemoryRouter>
      <WritingReview result={data} onRetry={onRetry} />
    </MemoryRouter>,
  );

const taskSection = (n) => screen.getByRole("region", { name: `Tâche ${n}` });

describe("WritingReview", () => {
  beforeEach(() => i18n.changeLanguage("fr"));
  afterEach(() => {
    cleanup();
    i18n.changeLanguage("en");
  });

  it("shows the total with a decimal comma, the level, the clock line and each task's grade", () => {
    show(result());
    expect(screen.getByText("12,3 sur 20")).toBeInTheDocument();
    expect(screen.getByText("Niveau estimé : B1")).toBeInTheDocument();
    expect(screen.getByText("Avec chrono, 1 pause")).toBeInTheDocument();
    for (const n of [1, 2, 3]) {
      const section = within(taskSection(n));
      expect(section.getByText(`Sujet ${n}`)).toBeInTheDocument();
      expect(section.getByText("6 mots (attendu : 60 à 120)")).toBeInTheDocument();
      expect(section.getByText(`Retour ${n}`)).toHaveAttribute("lang", "fr");
      expect(section.queryByText(`Feedback ${n}`)).toBeNull();
      expect(section.getByText(`${10 + n} sur 20`)).toBeInTheDocument();
    }
    expect(screen.queryByText("Correction en cours…")).toBeNull();
    expect(screen.getByRole("link", { name: "Retour à la préparation" })).toHaveAttribute("href", "/exam-prep/EE");
  });

  it.each([
    ["fr", 1, "B1", "Une tâche 1 seule peut montrer au plus le niveau B1."],
    ["fr", 2, "B2", "Une tâche 2 seule peut montrer au plus le niveau B2."],
    ["en", 1, "B1", "Task 1 on its own can show B1 at most."],
    ["en", 2, "B2", "Task 2 on its own can show B2 at most."],
  ])("says in %s why task %i alone shows %s at most, under the level", async (lang, n, level, line) => {
    await i18n.changeLanguage(lang);
    show(result({ kind: "exam_short", score: 20, percentage: 100, cefr_estimate: level, tasks: [task(n)] }));
    const estimate = screen.getByText(new RegExp(`^(Niveau estimé|Estimated level) ?: ${level}$`));
    expect(estimate.nextElementSibling).toHaveTextContent(line);
  });

  it.each([
    ["task 3 alone", { kind: "exam_short", tasks: [task(3)] }],
    ["a full test", {}],
    ["a task with no level", { kind: "exam_short", cefr_estimate: "", tasks: [task(1)] }],
    ["a task still being graded", { kind: "exam_short", status: "grading", cefr_estimate: null, tasks: [pending(1)] }],
  ])("has no ceiling line for %s", (_name, extra) => {
    show(result(extra));
    expect(screen.queryByText(/au plus le niveau/)).toBeNull();
  });

  it("falls back on the English feedback when the grader gave no French one", () => {
    show(result({ tasks: [task(1, { grading: { score: 11, max_score: 20, feedback_en: "Feedback 1" } })] }));
    expect(within(taskSection(1)).getByText("Feedback 1")).toHaveAttribute("lang", "en");
  });

  it("announces the total from the status that said it was grading", () => {
    const grading = result({ status: "grading", score: null, percentage: null, cefr_estimate: null, tasks: [pending(1)] });
    const view = show(grading);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Correction en cours…");
    view.rerender(
      <MemoryRouter>
        <WritingReview result={result()} onRetry={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("status")).toBe(status);
    expect(status).toHaveTextContent("Résultat : 12,3 sur 20");
  });

  it("says under its score that a task outside its word range is capped", () => {
    show(result({ tasks: [task(1, { word_count: 30, grading: { score: 9, max_score: 20, capped: true } }), task(2)] }));
    expect(within(taskSection(1)).getByText("Hors de la plage de mots : 10 sur 20 au maximum.")).toBeInTheDocument();
    expect(within(taskSection(2)).queryByText(/Hors de la plage/)).toBeNull();
  });

  it("has English copy for the announcement and the cap", async () => {
    await i18n.changeLanguage("en");
    show(result({ tasks: [task(1, { grading: { score: 9, max_score: 20, capped: true } })] }));
    expect(screen.getByRole("status")).toHaveTextContent("Result: 12.3 of 20");
    expect(screen.getByText("Outside the word range: 10 out of 20 at most.")).toBeInTheDocument();
  });

  it("shows the learner's text as French, whitespace kept", () => {
    show(result());
    const text = within(taskSection(1)).getByText(/voici le texte 1/);
    expect(text.textContent).toBe("Bonjour Lina,\nvoici le texte 1.");
    expect(text).toHaveAttribute("lang", "fr");
    expect(text).toHaveClass("whitespace-pre-wrap");
  });

  it("while grading says so, with no total yet", () => {
    show(
      result({
        status: "grading",
        score: null,
        percentage: null,
        cefr_estimate: null,
        tasks: [task(1), pending(2)],
      }),
    );
    expect(screen.getByRole("status")).toHaveTextContent("Correction en cours…");
    expect(screen.queryByText(/12,3/)).toBeNull();
    expect(screen.queryByText(/Niveau estimé/)).toBeNull();
    expect(screen.queryByText(/chrono/)).toBeNull();
    expect(within(taskSection(1)).getByText("Retour 1")).toBeInTheDocument();
    expect(within(taskSection(2)).getByText("Correction en cours…")).toBeInTheDocument();
  });

  it("an empty task says it scores 0", () => {
    show(
      result({
        tasks: [task(1, { text: "", word_count: 0, grading: { score: 0, max_score: 20, empty: true } })],
      }),
    );
    const section = within(taskSection(1));
    expect(section.getByText("Tâche vide, 0 sur 20")).toBeInTheDocument();
    expect(section.getByText("0 mot (attendu : 60 à 120)")).toBeInTheDocument();
    expect(section.queryByRole("definition")).toBeNull();
  });

  it("a failed or stalled task offers a retry", async () => {
    const onRetry = vi.fn();
    show(
      result({
        status: "failed",
        score: null,
        tasks: [pending(1, { grading_status: "failed" }), pending(2, { stalled: true }), task(3)],
      }),
      onRetry,
    );
    for (const n of [1, 2]) {
      expect(within(taskSection(n)).getByText("Correction indisponible pour cette tâche.")).toBeInTheDocument();
    }
    expect(within(taskSection(3)).queryByRole("button", { name: "Réessayer" })).toBeNull();
    await userEvent.click(within(taskSection(2)).getByRole("button", { name: "Réessayer" }));
    expect(onRetry).toHaveBeenCalledWith(1302);
    // The button goes once the task is graded again: the heading holds focus.
    expect(screen.getByRole("heading", { name: "Tâche 2" })).toHaveFocus();
  });

  it("says when a retry could not be started", () => {
    render(
      <MemoryRouter>
        <WritingReview
          result={result({ status: "failed", tasks: [pending(1, { grading_status: "failed" })] })}
          onRetry={vi.fn()}
          retryFailedId={1301}
        />
      </MemoryRouter>,
    );
    expect(within(taskSection(1)).getByRole("alert")).toHaveTextContent(
      "La nouvelle correction n'a pas pu être lancée. Réessaie.",
    );
  });
});
