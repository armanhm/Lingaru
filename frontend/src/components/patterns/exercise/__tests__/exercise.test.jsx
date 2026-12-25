import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, fireEvent, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import i18n from "../../../../i18n";
import en from "../../../../locales/en.json";
import fr from "../../../../locales/fr.json";

const authValue = {
  user: { username: "camille", mode: "general", target_language: "fr" },
  logout: vi.fn(),
};
vi.mock("../../../../contexts/AuthContext", () => ({ useAuth: () => authValue }));
vi.mock("../../../OnboardingModal", () => ({ default: () => null }));

import Layout from "../../../Layout";
import Surface from "../../../shell/Surface";
import { ExerciseBar, ExerciseCard, AnswerButtons, ExerciseEnd, ExerciseFeedback, useExerciseKeys } from "..";

function Where() {
  const { pathname } = useLocation();
  return <p data-testid="where">{pathname}</p>;
}

// `page` at /exercise, with /practice and /today beside it to land on.
function at(page, path = "/exercise") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/exercise" element={page} />
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(async () => {
  await i18n.changeLanguage("en");
});

describe("ExerciseBar", () => {
  it('shows title, progress and "4 of 12", Leave goes to backTo', async () => {
    const user = userEvent.setup();
    at(<ExerciseBar title="Flashcards" done={4} total={12} backTo="/practice" />);
    expect(screen.getByText("Flashcards")).toBeInTheDocument();
    expect(screen.getByText("4 of 12")).toBeInTheDocument();
    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "33");
    const leave = screen.getByRole("link", { name: "Leave" });
    expect(leave).toHaveAttribute("href", "/practice");
    await user.click(leave);
    expect(screen.getByTestId("where")).toHaveTextContent("/practice");
  });

  it("is sticky at the top of the scroll area, not fixed", () => {
    const { container } = at(<ExerciseBar title="Flashcards" done={0} total={3} backTo="/practice" />);
    const bar = container.firstElementChild;
    expect(bar.className).toMatch(/\bsticky\b/);
    expect(bar.className).toMatch(/\btop-0\b/);
    expect(bar.className).not.toMatch(/\bfixed\b/);
  });

  it("says it in French, with the same keys", async () => {
    await i18n.changeLanguage("fr");
    at(<ExerciseBar title="Cartes mémoire" done={4} total={12} backTo="/practice" />);
    expect(screen.getByRole("link", { name: "Quitter" })).toBeInTheDocument();
    expect(screen.getByText("4 sur 12")).toBeInTheDocument();
    expect(Object.keys(fr.exercise).sort()).toEqual(Object.keys(en.exercise).sort());
    expect(Object.keys(fr.exercise.end).sort()).toEqual(Object.keys(en.exercise.end).sort());
  });

  it("without a total yet, shows only Leave and the title", () => {
    at(<ExerciseBar title="Flashcards" done={0} total={0} backTo="/practice" />);
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.getByRole("link", { name: "Leave" })).toBeInTheDocument();
  });

  it("Escape leaves to backTo", async () => {
    const user = userEvent.setup();
    at(<ExerciseBar title="Flashcards" done={1} total={3} backTo="/today" />);
    await user.keyboard("{Escape}");
    expect(screen.getByTestId("where")).toHaveTextContent("/today");
  });

  it("can give its title an id, so a card can be named by it", () => {
    at(
      <>
        <ExerciseBar title="Review" done={0} total={2} backTo="/today" titleId="t1" />
        <ExerciseCard labelledBy="t1">
          <p>A question</p>
        </ExerciseCard>
      </>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Review" })).toHaveAttribute("id", "t1");
    expect(screen.getByRole("region", { name: "Review" })).toBeInTheDocument();
  });
});

describe("AnswerButtons", () => {
  const options = (n, onChoose) =>
    ["again", "hard", "good", "easy", "neutral"].slice(0, n).map((tone, i) => ({
      key: tone,
      label: `Choice ${i + 1}`,
      tone,
      onChoose: () => onChoose(tone),
    }));

  it("keys 1..n choose; at most four options", async () => {
    const user = userEvent.setup();
    const chosen = [];
    render(<AnswerButtons options={options(3, (k) => chosen.push(k))} />);
    expect(screen.getAllByRole("button")).toHaveLength(3);
    await user.keyboard("1");
    await user.keyboard("3");
    await user.keyboard("2");
    await user.keyboard("4"); // no fourth option: nothing
    expect(chosen).toEqual(["again", "good", "hard"]);
    await user.click(screen.getByRole("button", { name: "Choice 2" }));
    expect(chosen.at(-1)).toBe("hard");
    // The keys are shown once, in one quiet line.
    expect(screen.getByText("Keys 1 to 3")).toBeInTheDocument();

  });

  it("more than four is drawn and keyed anyway, with one console error in development", async () => {
    const user = userEvent.setup();
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const chosen = [];
    const { rerender } = render(<AnswerButtons options={options(5, (k) => chosen.push(k))} />);
    rerender(<AnswerButtons options={options(5, (k) => chosen.push(k))} />);
    expect(screen.getAllByRole("button")).toHaveLength(5);
    await user.keyboard("5");
    expect(chosen).toEqual(["neutral"]);
    expect(error).toHaveBeenCalledTimes(1);
    expect(error.mock.calls[0][0]).toMatch(/AnswerButtons: at most 4 options/);
    error.mockRestore();
  });

  it("a click and a key call onChoose the same way, with no argument", async () => {
    const user = userEvent.setup();
    const onChoose = vi.fn();
    render(<AnswerButtons options={[{ key: "a", label: "A", tone: "good", onChoose }]} />);
    await user.click(screen.getByRole("button", { name: "A" }));
    await user.keyboard("1");
    expect(onChoose.mock.calls).toEqual([[], []]);
  });

  it("gives each tone a colour that passes on glass, and a custom keys line", () => {
    render(<AnswerButtons options={options(4, () => {})} keysHint="Keys 1 to 4, or swipe" />);
    const [again, hard, good, easy] = screen.getAllByRole("button");
    expect(again).toHaveClass("text-err", "glass");
    expect(hard).toHaveClass("text-warn");
    expect(good).toHaveClass("text-accent");
    expect(easy).toHaveClass("text-ok");
    expect(screen.getByText("Keys 1 to 4, or swipe")).toBeInTheDocument();
    expect(screen.queryByText("Keys 1 to 4")).toBeNull();
  });

  it("disabled buttons ignore clicks and keys", async () => {
    const user = userEvent.setup();
    const chosen = [];
    render(<AnswerButtons disabled options={options(2, (k) => chosen.push(k))} />);
    await user.keyboard("1");
    for (const b of screen.getAllByRole("button")) expect(b).toBeDisabled();
    expect(chosen).toEqual([]);
  });

  it("while busy, the buttons keep focus and take no answer", async () => {
    const user = userEvent.setup();
    const onChoose = vi.fn();
    const two = [
      { key: "le", label: "le", onChoose },
      { key: "la", label: "la", onChoose },
    ];
    const { rerender } = render(<AnswerButtons options={two} />);
    const first = screen.getByRole("button", { name: "le" });
    first.focus();
    rerender(<AnswerButtons options={two} busy />);
    expect(first).toHaveFocus();
    expect(first).toHaveAttribute("aria-disabled", "true");
    expect(first).not.toBeDisabled();
    await user.click(first);
    await user.keyboard("1");
    expect(onChoose).not.toHaveBeenCalled();
    expect(first).toHaveFocus();
  });

  it("without busy, nothing changes", () => {
    render(<AnswerButtons options={options(2, () => {})} />);
    for (const b of screen.getAllByRole("button")) expect(b).not.toHaveAttribute("aria-disabled");
  });
});

describe("useExerciseKeys", () => {
  function Keys({ onLeave, bindings }) {
    useExerciseKeys({ onLeave, bindings });
    return (
      <div>
        <input aria-label="answer" />
        <button type="button">other</button>
      </div>
    );
  }

  it("Escape leaves, but only blurs when a text field has focus", async () => {
    const user = userEvent.setup();
    const onLeave = vi.fn();
    render(<Keys onLeave={onLeave} />);
    const field = screen.getByRole("textbox", { name: "answer" });
    await user.click(field);
    expect(field).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(onLeave).not.toHaveBeenCalled();
    expect(field).not.toHaveFocus();
    await user.keyboard("{Escape}");
    expect(onLeave).toHaveBeenCalledTimes(1);
  });

  it("bindings run on their key, not while typing, not with a modifier, not on repeat", async () => {
    const user = userEvent.setup();
    const seen = [];
    render(<Keys bindings={{ x: () => seen.push("x"), ArrowLeft: () => seen.push("left") }} />);
    await user.keyboard("x{ArrowLeft}");
    expect(seen).toEqual(["x", "left"]);
    await user.click(screen.getByRole("textbox", { name: "answer" }));
    await user.keyboard("x");
    expect(seen).toEqual(["x", "left"]);
    fireEvent.keyDown(document.body, { key: "x", ctrlKey: true });
    fireEvent.keyDown(document.body, { key: "x", repeat: true });
    expect(seen).toEqual(["x", "left"]);
  });

  it("Space and Enter on a focused button keep the button's own action", async () => {
    const user = userEvent.setup();
    const seen = [];
    render(<Keys bindings={{ " ": () => seen.push("space"), Enter: () => seen.push("enter") }} />);
    screen.getByRole("button", { name: "other" }).focus();
    await user.keyboard(" {Enter}");
    expect(seen).toEqual([]);
    document.activeElement.blur();
    await user.keyboard(" {Enter}");
    expect(seen).toEqual(["space", "enter"]);
  });
});

describe("ExerciseCard", () => {
  it("is one glass card, at most about 560 px, labelled by its prompt", () => {
    render(
      <ExerciseCard labelledBy="prompt">
        <h2 id="prompt">la bibliothèque</h2>
      </ExerciseCard>,
    );
    const card = screen.getByRole("region", { name: "la bibliothèque" });
    expect(card).toHaveClass("glass");
    expect(card.className).toMatch(/max-w-\[560px\]/);
    expect(card).toHaveAttribute("tabindex", "-1");
  });

  it("is where the skip link leads in focus", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/exercise"]}>
        <Routes>
          <Route element={<Layout />}>
            <Route
              path="exercise"
              element={
                <Surface sky focus>
                  <ExerciseCard labelledBy="prompt">
                    <h2 id="prompt">la bibliothèque</h2>
                  </ExerciseCard>
                </Surface>
              }
            />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    const skip = screen.getByRole("link", { name: en.layout.skipToContent });
    await user.click(skip);
    expect(screen.getByRole("region", { name: "la bibliothèque" })).toHaveFocus();
  });

  it("without a card (still loading), the skip link leads to main", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/exercise"]}>
        <Routes>
          <Route element={<Layout />}>
            <Route path="exercise" element={<Surface sky focus><p>Loading</p></Surface>} />
          </Route>
        </Routes>
      </MemoryRouter>,
    );
    await user.click(screen.getByRole("link", { name: en.layout.skipToContent }));
    expect(screen.getByRole("main")).toHaveFocus();
  });
});

describe("ExerciseEnd", () => {
  it("shows how many were right and what to review, with Again and Back", () => {
    at(<ExerciseEnd right={5} total={8} review={3} onAgain={() => {}} backTo="/practice" />);
    expect(screen.getByRole("heading", { name: "Session done" })).toBeInTheDocument();
    expect(screen.getByText("5 of 8 right")).toBeInTheDocument();
    expect(screen.getByText("3 to review")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Again" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Practice" })).toHaveAttribute("href", "/practice");
  });

  it("Again calls the page's onAgain and leaves the address alone", async () => {
    const onAgain = vi.fn();
    at(<ExerciseEnd right={1} total={2} review={1} onAgain={onAgain} backTo="/practice" />);
    await userEvent.click(screen.getByRole("button", { name: "Again" }));
    expect(onAgain).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("where")).toBeNull();
  });

  it("says when nothing is left to review, and in French", async () => {
    const { unmount } = at(<ExerciseEnd right={2} total={2} review={0} onAgain={() => {}} backTo="/practice" />);
    expect(screen.getByText("Nothing to review")).toBeInTheDocument();
    unmount();
    await i18n.changeLanguage("fr");
    at(<ExerciseEnd right={1} total={4} review={3} onAgain={() => {}} backTo="/practice" />);
    expect(screen.getByText("1 réponse juste sur 4")).toBeInTheDocument();
    expect(screen.getByText("3 à revoir")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Recommencer" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Retour à l'entraînement" })).toBeInTheDocument();
  });

  it("takes another back label", () => {
    at(<ExerciseEnd right={1} total={1} review={0} onAgain={() => {}} backTo="/today" backLabel="Back to Today" />);
    expect(screen.getByRole("link", { name: "Back to Today" })).toHaveAttribute("href", "/today");
  });

  it("shows a page's own end content between the counts and the actions", () => {
    at(<ExerciseEnd right={1} total={2} review={1} onAgain={() => {}} backTo="/practice"><p>Per pronoun</p></ExerciseEnd>);
    const extra = screen.getByText("Per pronoun");
    expect(screen.getByRole("region", { name: "Session done" })).toContainElement(extra);
    expect(screen.getByText("1 of 2 right").compareDocumentPosition(extra) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(extra.compareDocumentPosition(screen.getByRole("button", { name: "Again" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("takes one more action beside Again and the way back", () => {
    at(<ExerciseEnd right={1} total={1} review={0} onAgain={() => {}} backTo="/practice" action={<a href="/lesson/5">Next lesson</a>} />);
    const row = screen.getByRole("button", { name: "Again" }).parentElement;
    expect(within(row).getByRole("link", { name: "Next lesson" })).toBeInTheDocument();
    expect(within(row).getByRole("link", { name: "Back to Practice" })).toBeInTheDocument();
  });

  it("a page's own summary replaces the counts", () => {
    at(
      <ExerciseEnd right={6} total={6} review={0} onAgain={() => {}} backTo="/mini-games" summary={<p>6 pairs in 9 moves</p>}>
        <p>Per pair</p>
      </ExerciseEnd>,
    );
    const end = screen.getByRole("region", { name: "Session done" });
    expect(within(end).getByText("6 pairs in 9 moves")).toBeInTheDocument();
    expect(screen.queryByText(/right$/)).toBeNull();
    expect(screen.queryByText("Nothing to review")).toBeNull();
    expect(within(end).getByText("Per pair")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Again" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to Practice" })).toHaveAttribute("href", "/mini-games");
  });
});

afterEach(() => {
  delete document.documentElement.dataset.chrome;
});

describe("ExerciseFeedback", () => {
  const inCard = (feedback) =>
    render(
      <ExerciseCard labelledBy="q">
        <p id="q">Complète : je ___ du pain.</p>
        {feedback}
      </ExerciseCard>,
    );

  it("a right answer: the word Right and the answer in the success colour", () => {
    inCard(<ExerciseFeedback correct given="j'achète" expected="j'achète" lang="fr" />);
    expect(screen.getByText(en.exercise.feedback.right)).toHaveClass("text-ok");
    const answer = screen.getByText("j'achète");
    expect(answer).toHaveClass("text-ok");
    expect(answer).toHaveAttribute("lang", "fr");
    expect(document.querySelector("del")).toBeNull();
  });

  it("a wrong answer: struck through, the right one beside it, then the why", () => {
    inCard(<ExerciseFeedback given="je achète" expected="j'achète" why="Before a vowel, je becomes j'." lang="fr" />);
    expect(screen.getByText(en.exercise.feedback.wrong)).toHaveClass("text-fg");
    const wrong = screen.getByText("je achète").closest("del");
    const right = screen.getByText("j'achète").closest("ins");
    expect(wrong).toHaveClass("line-through", "text-err");
    expect(right).toHaveClass("text-ok", "no-underline");
    expect(wrong.nextElementSibling).toBe(right);
    expect(screen.getByText("Before a vowel, je becomes j'.")).toHaveClass("text-fg-2");
    // A screen reader hears which is which, not only the strike and the colours.
    expect(screen.getByText(en.exercise.feedback.given)).toHaveClass("sr-only");
    expect(screen.getByText(en.exercise.feedback.expected)).toHaveClass("sr-only");
    // The answers are read in their language, the labels in the interface's.
    expect(screen.getByText("je achète")).toHaveAttribute("lang", "fr");
    expect(screen.getByText(en.exercise.feedback.given)).not.toHaveAttribute("lang");
  });

  it.each([
    ["en", "You already answered this question. Your first answer counts."],
    ["fr", "Tu as déjà répondu à cette question. C'est ta première réponse qui compte."],
  ])("answered already (repeat): the first answer's result, one calm line, announced once (%s)", async (language, line) => {
    await i18n.changeLanguage(language);
    vi.useFakeTimers();
    try {
      inCard(<ExerciseFeedback repeat given="mange" expected="mangé" why="Accord." lang="fr" />);
      expect(screen.getByText(line)).toBeInTheDocument();
      const live = screen.getByRole("status");
      expect(live.textContent.split(line.replace(/\.$/, ""))).toHaveLength(2);
      expect(live.textContent).toMatch(/Accord\.$/);
      act(() => vi.advanceTimersByTime(1600));
      expect(live).toBeEmptyDOMElement();
    } finally {
      vi.useRealTimers();
      await i18n.changeLanguage("en");
    }
  });

  it("no answer given (noAnswer): said in words in the interface's language, never struck through, then the right one", () => {
    vi.useFakeTimers();
    try {
      inCard(<ExerciseFeedback noAnswer expected="j'achète" why="Time's up." lang="fr" />);
      const none = screen.getByText(en.exercise.feedback.noAnswer);
      expect(none.closest("del")).toBeNull();
      expect(none.closest("[lang]")).toBeNull();
      const right = screen.getByText("j'achète");
      expect(right).toHaveAttribute("lang", "fr");
      expect(right.closest("p")).toHaveClass("text-ok");
      expect(document.querySelector("del")).toBeNull();
      expect(screen.getByRole("status")).toHaveTextContent("Not quite. No answer. The answer: j'achète. Time's up.");
    } finally {
      vi.useRealTimers();
    }
  });

  it("mostly right (mostly): accepted, the word in amber, the accent to mind and what was written", () => {
    vi.useFakeTimers();
    try {
      const { container } = inCard(
        <ExerciseFeedback correct mostly given="hopital" expected="l'hôpital" why="It means hospital." lang="fr" />,
      );
      expect(container.querySelector('[data-exercise-feedback="mostly"]')).not.toBeNull();
      const verdict = screen.getByText(en.exercise.feedback.mostly);
      expect(verdict).toHaveClass("text-warn");
      expect(verdict).not.toHaveClass("text-ok", "text-err");
      expect(verdict.querySelector("svg")).not.toBeNull();
      const word = screen.getByText("l'hôpital");
      expect(word).toHaveClass("text-warn");
      expect(word).toHaveAttribute("lang", "fr");
      // The note names the letter and what was written, both in French.
      const note = screen.getByText(/Mind the accent:/, { selector: "p.text-fg-2" });
      expect(note).toHaveTextContent("Mind the accent: ô. You wrote hopital.");
      expect(within(note).getByText("ô")).toHaveAttribute("lang", "fr");
      expect(within(note).getByText("hopital")).toHaveAttribute("lang", "fr");
      // Nothing struck, nothing in the error colour: it is not a wrong answer.
      expect(document.querySelector("del")).toBeNull();
      expect(document.querySelector(".text-err")).toBeNull();
      expect(screen.getByRole("status")).toHaveTextContent(
        "Mostly right. l'hôpital. Mind the accent: ô. You wrote hopital. It means hospital.",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("mostly right names every letter to mind, each once, and in French says tu", async () => {
    const first = inCard(<ExerciseFeedback correct mostly given="Ecole" expected="école" lang="fr" />);
    expect(screen.getByText(/Mind the accent:/, { selector: "p.text-fg-2" })).toHaveTextContent("Mind the accent: é. You wrote Ecole.");
    first.unmount();
    await i18n.changeLanguage("fr");
    render(<ExerciseFeedback correct mostly given="elevee" expected="élevée" lang="fr" />);
    expect(screen.getByText(fr.exercise.feedback.mostly)).toHaveClass("text-warn");
    expect(screen.getByText(/Attention aux accents/, { selector: "p.text-fg-2" })).toHaveTextContent("Attention aux accents : é. Tu as écrit elevee.");
  });

  it("mostly right with words that cannot be lined up still says to mind the accents", () => {
    inCard(<ExerciseFeedback correct mostly given="hopital" expected="un hôpital neuf" lang="fr" />);
    expect(screen.getByText(/Mind the accents\./, { selector: "p.text-fg-2" })).toHaveTextContent("Mind the accents. You wrote hopital.");
  });

  it("right but for its accents (spelling): one calm line with the right spelling, announced", () => {
    vi.useFakeTimers();
    try {
      const { container } = inCard(
        <ExerciseFeedback correct given="recois" expected="reçois" spelling="reçois" why="Cédille devant o." lang="fr" />,
      );
      expect(container.querySelector('[data-exercise-feedback="right"]')).not.toBeNull();
      const word = screen.getByText("reçois");
      expect(word).toHaveAttribute("lang", "fr");
      expect(word.closest("p")).toHaveTextContent("Good. With the accents: reçois.");
      expect(word.closest("p").querySelector("svg")).not.toBeNull();
      expect(screen.queryByText(en.exercise.feedback.right)).toBeNull();
      expect(document.querySelector("del, .text-err, .text-warn")).toBeNull();
      expect(screen.getByRole("status")).toHaveTextContent("Good. With the accents: reçois. Cédille devant o.");
    } finally {
      vi.useRealTimers();
    }
  });

  it("a wrong answer never shows the spelling line", () => {
    const { container } = inCard(<ExerciseFeedback given="mange" expected="mangé" spelling="mangé" lang="fr" />);
    expect(container.querySelector('[data-exercise-feedback="wrong"]')).not.toBeNull();
    expect(screen.queryByText(/With the accents/)).toBeNull();
  });

  it("mostly without correct is a wrong answer as before", () => {
    const { container } = inCard(<ExerciseFeedback mostly given="hopitaux" expected="l'hôpital" lang="fr" />);
    expect(container.querySelector('[data-exercise-feedback="wrong"]')).not.toBeNull();
    expect(screen.queryByText(en.exercise.feedback.mostly)).toBeNull();
  });

  it("announces the result once in a polite status, then clears it", () => {
    vi.useFakeTimers();
    try {
      inCard(<ExerciseFeedback given="je achète" expected="j'achète" why="Before a vowel, je becomes j'." />);
      const status = screen.getByRole("status");
      expect(status).toHaveAttribute("aria-live", "polite");
      expect(status).toHaveTextContent(
        "Not quite. Your answer: je achète. The answer: j'achète. Before a vowel, je becomes j'.",
      );
      act(() => vi.advanceTimersByTime(1500));
      expect(status).toBeEmptyDOMElement();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keyed by the question, two right answers in a row are each announced", () => {
    const { rerender } = render(<ExerciseFeedback key="q1" correct expected="la gare" />);
    expect(screen.getByRole("status")).toHaveTextContent("Right. la gare");
    rerender(<ExerciseFeedback key="q2" correct expected="la gare" />);
    expect(screen.getByRole("status")).toHaveTextContent("Right. la gare");
  });

  it("speaks French with tu", async () => {
    await i18n.changeLanguage("fr");
    inCard(<ExerciseFeedback given="je achète" expected="j'achète" />);
    expect(screen.getByText(fr.exercise.feedback.wrong)).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Ta réponse : je achète. La bonne réponse : j'achète");
    expect(Object.keys(fr.exercise.feedback).sort()).toEqual(Object.keys(en.exercise.feedback).sort());
    expect(JSON.stringify(fr.exercise.feedback)).not.toMatch(/\b(vous|votre|vos)\b/i);
    expect(JSON.stringify([en.exercise.feedback, fr.exercise.feedback])).not.toContain(String.fromCodePoint(0x2014));
  });
});
