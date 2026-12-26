import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";

const showToast = vi.hoisted(() => vi.fn());
vi.mock("../../api/grammar", () => ({
  submitGrammarAnswer: vi.fn(),
  completeGrammarSession: vi.fn(),
  startGrammarSession: vi.fn(),
  getGrammarSession: vi.fn(),
}));
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => ({ showToast }) }));
vi.mock("../../hooks/useResumeSession", () => ({ markActivity: vi.fn(), clearActivity: vi.fn() }));

import {
  submitGrammarAnswer,
  completeGrammarSession,
  getGrammarSession,
  startGrammarSession,
} from "../../api/grammar";
import { markActivity, clearActivity } from "../../hooks/useResumeSession";
import { shellRoute } from "../../test/routeTable";
import GrammarDrill from "../GrammarDrill";

const TOPIC = { id: 3, slug: "passe-compose", title: "Le passé composé", cefr_level: "A2" };
const I1 = {
  id: "i1",
  type: "mcq",
  prompt: "Hier, j'___ mangé une crêpe.",
  options: ["ai", "suis", "es", "a"],
  correct_answer: "ai",
  explanation: "Manger se conjugue avec avoir.",
};
const I2 = {
  id: "i2",
  type: "fill_blank",
  prompt: "Je ___ mange ___ de viande.",
  correct_answer: "ne, pas",
  explanation: "La négation entoure le verbe.",
};
const SESSION = { session_id: 9, topic: TOPIC, items: [I1, I2] };
const NEXT = {
  session_id: 10,
  topic: TOPIC,
  items: [{ ...I1, id: "j1", prompt: "Tu ___ parlé à Lucie ?", options: ["as", "es", "a"], correct_answer: "as" }],
};
const SUMMARY = {
  score: 2,
  total: 2,
  accuracy: 100,
  mastery_after: 72,
  mastery_delta: 6,
  new_status: "learning",
  xp_earned: 15,
};

const I3 = {
  id: "i3",
  type: "fill_blank",
  prompt: "Je ___ un colis. (recevoir)",
  correct_answer: "reçois",
  explanation: "Recevoir prend une cédille devant o.",
};
const refused = (status, data) => Object.assign(new Error("refused"), { response: { status, data } });
// The server's verdict on an answer, as POST answer/ returns it.
const verdict = (correct, spelling = null) => ({ data: { ok: true, correct, spelling, running_score: 0 } });

// Where the page is, and a way back through the history: Again replaces the
// address, so back skips the finished session.
function Where() {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <p>at {location.pathname}</p>
      <button type="button" onClick={() => navigate(-1)}>history back</button>
    </>
  );
}

function open(id = 9) {
  return render(
    <MemoryRouter initialEntries={["/grammar/topics/passe-compose", `/grammar/drill/${id}`]} initialIndex={1}>
      <Routes>
        <Route path="*" element={<Where />} />
        <Route
          path="/grammar/drill/:sessionId"
          element={
            <>
              <GrammarDrill />
              <Where />
            </>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
}

const region = () => screen.getByRole("region");

// Answers i1 right by key, i2 right in its field, and goes on to the end.
async function playThrough(user) {
  await screen.findByRole("group", { name: en.grammar.drill.choices });
  await user.keyboard("1");
  await user.click(await screen.findByRole("button", { name: en.grammar.drill.next }));
  await user.type(await screen.findByRole("textbox"), "ne pas{Enter}");
  await user.click(await screen.findByRole("button", { name: en.grammar.drill.seeResults }));
  return screen.findByRole("heading", { name: en.exercise.end.title });
}

beforeEach(async () => {
  await i18n.changeLanguage("en");
  vi.clearAllMocks();
  sessionStorage.clear();
  sessionStorage.setItem("grammar_session_9", JSON.stringify(SESSION));
  submitGrammarAnswer.mockResolvedValue(verdict(true));
  completeGrammarSession.mockResolvedValue({ data: { ...SUMMARY } });
  startGrammarSession.mockResolvedValue({ data: structuredClone(NEXT) });
  getGrammarSession.mockRejectedValue(refused(404, { code: "session_not_found" }));
});
afterEach(async () => {
  sessionStorage.clear();
  await i18n.changeLanguage("en");
});

describe("GrammarDrill", () => {
  it("is an exercise on the sky in focus", () => {
    expect(shellRoute("grammar/drill/:sessionId")).toEqual({
      element: "<Surface sky focus><GrammarDrill /></Surface>",
      inGroup: false,
    });
  });

  it("asks each item with the bar's count; key 1 answers the choice", async () => {
    const user = userEvent.setup();
    open();
    expect(screen.getByRole("heading", { level: 1, name: TOPIC.title })).toBeInTheDocument();
    expect(screen.getByText("0 of 2")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: I1.prompt })).toBeInTheDocument();
    expect(within(region()).getByText("A2")).toBeInTheDocument();
    const group = screen.getByRole("group", { name: en.grammar.drill.choices });
    expect(within(group).getAllByRole("button").map((b) => b.textContent)).toEqual(I1.options);
    expect(markActivity).toHaveBeenCalledWith(expect.any(String), "/grammar/drill/9");
    expect(getGrammarSession).not.toHaveBeenCalled();
    await user.keyboard("1");
    expect(submitGrammarAnswer).toHaveBeenCalledWith("9", "i1", "ai");
    expect(await screen.findByText(en.exercise.feedback.right)).toBeInTheDocument();
    expect(screen.getByText(I1.explanation)).toBeInTheDocument();
    expect(screen.getByText("1 of 2")).toBeInTheDocument();
    await waitFor(() => expect(region()).toHaveFocus());
  });

  it("a wrong choice is struck through beside the right one", async () => {
    const user = userEvent.setup();
    submitGrammarAnswer.mockResolvedValue(verdict(false));
    open();
    await screen.findByRole("group", { name: en.grammar.drill.choices });
    await user.keyboard("2");
    expect(submitGrammarAnswer).toHaveBeenCalledWith("9", "i1", "suis");
    expect(await screen.findByText(en.exercise.feedback.wrong)).toBeInTheDocument();
    expect(within(region()).getByText("suis").closest("del")).not.toBeNull();
    expect(within(region()).getByText("ai").closest("ins")).not.toBeNull();
  });

  it("takes one answer however fast the keys come", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByRole("group", { name: en.grammar.drill.choices });
    await user.keyboard("12");
    await screen.findByText(en.exercise.feedback.right);
    expect(submitGrammarAnswer).toHaveBeenCalledTimes(1);
  });

  it("sends a typed answer as it was typed, and the server's verdict stands", async () => {
    const user = userEvent.setup();
    sessionStorage.setItem("grammar_session_9", JSON.stringify({ ...SESSION, items: [I2] }));
    open();
    const field = await screen.findByRole("textbox", { name: en.grammar.drill.label.fill_blank });
    expect(field).toHaveFocus();
    await user.type(field, "  PAS   ne {Enter}");
    expect(submitGrammarAnswer).toHaveBeenLastCalledWith("9", "i2", "  PAS   ne ");
    expect(await screen.findByText(en.exercise.feedback.right)).toBeInTheDocument();
  });

  it("does not check the answer itself: a wrong verdict on the exact text shows as wrong", async () => {
    const user = userEvent.setup();
    submitGrammarAnswer.mockResolvedValue(verdict(false));
    sessionStorage.setItem("grammar_session_9", JSON.stringify({ ...SESSION, items: [I3] }));
    open();
    await user.type(await screen.findByRole("textbox"), "reçois{Enter}");
    expect(await screen.findByText(en.exercise.feedback.wrong)).toBeInTheDocument();
  });

  it.each([
    ["en", "Good. With the accents: reçois."],
    ["fr", "Bien. Avec les accents : reçois."],
  ])("a right answer without its accents shows the spelling in one calm line (%s)", async (language, line) => {
    await i18n.changeLanguage(language);
    const user = userEvent.setup();
    submitGrammarAnswer.mockResolvedValue(verdict(true, "reçois"));
    sessionStorage.setItem("grammar_session_9", JSON.stringify({ ...SESSION, items: [I3] }));
    const { container } = open();
    await user.type(await screen.findByRole("textbox"), "recois{Enter}");
    await waitFor(() => expect(container.querySelector("[data-exercise-feedback=right]")).not.toBeNull());
    expect(screen.getByText((_, node) => node.tagName === "P" && node.textContent === line)).toBeInTheDocument();
    expect(region().querySelector("del")).toBeNull();
    expect(screen.getByText(I3.explanation)).toBeInTheDocument();
  });

  it("waits for a slow verdict, with the field closed", async () => {
    const user = userEvent.setup();
    let reply;
    submitGrammarAnswer.mockReturnValue(new Promise((resolve) => { reply = resolve; }));
    sessionStorage.setItem("grammar_session_9", JSON.stringify({ ...SESSION, items: [I3] }));
    open();
    await user.type(await screen.findByRole("textbox"), "reçois{Enter}");
    await new Promise((resolve) => setTimeout(resolve, 450));
    expect(screen.getByRole("textbox")).toBeDisabled();
    expect(screen.queryByText(en.exercise.feedback.right)).toBeNull();
    reply(verdict(true));
    expect(await screen.findByText(en.exercise.feedback.right)).toBeInTheDocument();
  });

  it("an answer that cannot be sent says so, and Retry sends the same one", async () => {
    const user = userEvent.setup();
    submitGrammarAnswer.mockRejectedValueOnce(new Error("offline"));
    sessionStorage.setItem("grammar_session_9", JSON.stringify({ ...SESSION, items: [I3] }));
    open();
    await user.type(await screen.findByRole("textbox"), "recois{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(en.grammar.drill.answerError);
    expect(screen.getByText("0 of 1")).toBeInTheDocument();
    await waitFor(() => expect(region()).toHaveFocus());
    submitGrammarAnswer.mockResolvedValue(verdict(true, "reçois"));
    await user.click(screen.getByRole("button", { name: en.common.retry }));
    await waitFor(() => expect(region().querySelector("[data-exercise-feedback=right]")).not.toBeNull());
    expect(submitGrammarAnswer.mock.calls).toEqual([["9", "i3", "recois"], ["9", "i3", "recois"]]);
    expect(screen.getByText("1 of 1")).toBeInTheDocument();
  });

  it("a hung answer: a quiet line after a second, focus on the card, then Retry", async () => {
    vi.useFakeTimers();
    try {
      const pass = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));
      // As axios does with the 15 s timeout: it rejects with no response.
      submitGrammarAnswer.mockImplementationOnce(
        () => new Promise((_, reject) => { setTimeout(() => reject(new Error("timeout of 15000ms exceeded")), 15000); }),
      );
      sessionStorage.setItem("grammar_session_9", JSON.stringify({ ...SESSION, items: [I3] }));
      open();
      const field = screen.getByRole("textbox");
      fireEvent.change(field, { target: { value: "reçois" } });
      fireEvent.submit(field.closest("form"));
      await pass(0);
      expect(field).toBeDisabled();
      expect(region()).toHaveFocus();
      const line = screen.getByRole("status");
      await pass(900);
      expect(line).toBeEmptyDOMElement();
      await pass(200);
      expect(line).toHaveTextContent(en.grammar.drill.checking);
      expect(screen.queryByRole("alert")).toBeNull();
      await pass(14000);
      expect(screen.getByRole("alert")).toHaveTextContent(en.grammar.drill.answerError);
      expect(screen.queryByText(en.grammar.drill.checking)).toBeNull();
      expect(region()).toHaveFocus();
      fireEvent.click(screen.getByRole("button", { name: en.common.retry }));
      await pass(400);
      expect(screen.getByText(en.exercise.feedback.right)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a quick answer never shows the waiting line", async () => {
    vi.useFakeTimers();
    try {
      open();
      fireEvent.click(screen.getByRole("button", { name: "ai" }));
      await act(() => vi.advanceTimersByTimeAsync(400));
      expect(screen.getByText(en.exercise.feedback.right)).toBeInTheDocument();
      await act(() => vi.advanceTimersByTimeAsync(3000));
      expect(screen.queryByText(en.grammar.drill.checking)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("a session the server does not know has expired", async () => {
    const user = userEvent.setup();
    submitGrammarAnswer.mockRejectedValue(refused(404, { code: "session_not_found" }));
    open();
    await screen.findByRole("group", { name: en.grammar.drill.choices });
    await user.keyboard("1");
    expect(await screen.findByText(en.grammar.drill.expired)).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: en.grammar.drill.choices })).toBeNull();
    expect(screen.getByRole("region", { name: en.grammar.drill.expired })).toHaveFocus();
  });

  it.each([
    [404, { code: "item_gone" }],
    [400, { user_answer: ["Null characters are not allowed."] }],
  ])("one answer refused (%s) is skipped, and the rest can be finished", async (status, body) => {
    const user = userEvent.setup();
    submitGrammarAnswer.mockRejectedValueOnce(refused(status, body));
    open();
    await screen.findByRole("group", { name: en.grammar.drill.choices });
    await user.keyboard("1");
    expect(await screen.findByRole("alert")).toHaveTextContent(en.grammar.drill.refused);
    expect(screen.queryByRole("group", { name: en.grammar.drill.choices })).toBeNull();
    expect(screen.queryByRole("button", { name: en.common.retry })).toBeNull();
    await user.click(screen.getByRole("button", { name: en.grammar.drill.next }));
    const field = await screen.findByRole("textbox");
    expect(field).toHaveFocus();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("1 of 2")).toBeInTheDocument();
    await user.type(field, "ne pas{Enter}");
    await user.click(await screen.findByRole("button", { name: en.grammar.drill.seeResults }));
    expect(await screen.findByRole("heading", { name: en.exercise.end.title })).toBeInTheDocument();
    expect(completeGrammarSession).toHaveBeenCalledTimes(1);
  });

  it("a refused last answer leads to the results, by Enter too", async () => {
    const user = userEvent.setup();
    submitGrammarAnswer.mockRejectedValue(refused(404, { code: "item_gone" }));
    sessionStorage.setItem("grammar_session_9", JSON.stringify({ ...SESSION, items: [I3] }));
    open();
    await user.type(await screen.findByRole("textbox"), "reçois{Enter}");
    expect(await screen.findByRole("button", { name: en.grammar.drill.seeResults })).toBeInTheDocument();
    await waitFor(() => expect(region()).toHaveFocus());
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("heading", { name: en.exercise.end.title })).toBeInTheDocument();
  });

  it("the field takes no more than the server does", async () => {
    sessionStorage.setItem("grammar_session_9", JSON.stringify({ ...SESSION, items: [I3] }));
    open();
    expect(await screen.findByRole("textbox")).toHaveAttribute("maxlength", "2000");
  });

  it("Enter continues once after the feedback; Enter in the field checks", async () => {
    const user = userEvent.setup();
    open();
    await screen.findByRole("group", { name: en.grammar.drill.choices });
    await user.keyboard("1");
    await screen.findByText(en.exercise.feedback.right);
    await waitFor(() => expect(region()).toHaveFocus());
    await user.keyboard("{Enter}");
    const field = await screen.findByRole("textbox");
    expect(screen.getByRole("region", { name: I2.prompt })).toBeInTheDocument();
    // A second Enter in the empty field neither checks nor skips.
    await user.keyboard("{Enter}");
    expect(submitGrammarAnswer).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("textbox")).toBe(field);
    await user.type(field, "ne pas{Enter}");
    expect(submitGrammarAnswer).toHaveBeenCalledTimes(2);
    expect(await screen.findByText(en.exercise.feedback.right)).toBeInTheDocument();
    expect(screen.getByRole("region", { name: I2.prompt })).toBeInTheDocument();
    expect(completeGrammarSession).not.toHaveBeenCalled();
  });

  it("ends with the score, the mastery and the XP", async () => {
    const user = userEvent.setup();
    open();
    await playThrough(user);
    await waitFor(() => expect(region()).toHaveFocus());
    expect(completeGrammarSession).toHaveBeenCalledWith("9");
    expect(screen.getByText("2 of 2 right")).toBeInTheDocument();
    expect(screen.getByRole("progressbar", { name: en.grammar.drill.mastery })).toHaveAttribute("aria-valuenow", "72");
    expect(screen.getByText(en.grammar.drill.climbed.replace("{{delta}}", "6"))).toBeInTheDocument();
    expect(showToast).toHaveBeenCalledWith(expect.stringContaining("15"), "success");
    expect(clearActivity).toHaveBeenCalled();
    expect(document.body.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it("says mastered, or to repeat, by the result", async () => {
    const user = userEvent.setup();
    completeGrammarSession.mockResolvedValue({ data: { ...SUMMARY, new_status: "mastered", mastery_after: 91 } });
    const { unmount } = open();
    await playThrough(user);
    expect(screen.getByText(en.grammar.drill.mastered)).toBeInTheDocument();
    unmount();
    sessionStorage.setItem("grammar_session_9", JSON.stringify(SESSION));
    completeGrammarSession.mockResolvedValue({ data: { ...SUMMARY, score: 0, mastery_delta: 0 } });
    open();
    await playThrough(user);
    expect(screen.getByText(en.grammar.drill.repeat)).toBeInTheDocument();
  });

  it("Again starts a new drill of the same topic", async () => {
    const user = userEvent.setup();
    open();
    await playThrough(user);
    await user.click(screen.getByRole("button", { name: en.exercise.end.again }));
    expect(await screen.findByRole("region", { name: NEXT.items[0].prompt })).toBeInTheDocument();
    expect(startGrammarSession).toHaveBeenCalledWith({ topicId: 3, mode: "drill" });
    expect(getGrammarSession).not.toHaveBeenCalled();
    expect(screen.getByText("at /grammar/drill/10")).toBeInTheDocument();
    expect(screen.getByText("0 of 1")).toBeInTheDocument();
    await waitFor(() => expect(region()).toHaveFocus());
    await user.click(screen.getByRole("button", { name: "history back" }));
    expect(await screen.findByText("at /grammar/topics/passe-compose")).toBeInTheDocument();
  });

  it("an Again that cannot start says so, and Retry tries again", async () => {
    const user = userEvent.setup();
    startGrammarSession.mockRejectedValueOnce(new Error("offline"));
    open();
    await playThrough(user);
    await user.click(screen.getByRole("button", { name: en.exercise.end.again }));
    expect(await screen.findByRole("alert")).toHaveTextContent(en.grammar.drill.againError);
    await user.click(screen.getByRole("button", { name: en.common.retry }));
    expect(await screen.findByRole("region", { name: NEXT.items[0].prompt })).toBeInTheDocument();
    expect(startGrammarSession).toHaveBeenCalledTimes(2);
  });

  it("Leave and the way back go to the topic page", async () => {
    const user = userEvent.setup();
    open();
    expect(screen.getByRole("link", { name: en.exercise.leave })).toHaveAttribute("href", "/grammar/topics/passe-compose");
    await playThrough(user);
    expect(screen.getByRole("link", { name: en.grammar.drill.backToTopic })).toHaveAttribute(
      "href",
      "/grammar/topics/passe-compose",
    );
  });

  it("with no stored session, says so and leads back to Grammar", async () => {
    sessionStorage.clear();
    open();
    expect(await screen.findByText(en.grammar.drill.expired)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.grammar.drill.backToGrammar })).toHaveAttribute("href", "/grammar");
    expect(screen.getByRole("link", { name: en.exercise.leave })).toHaveAttribute("href", "/grammar");
    expect(submitGrammarAnswer).not.toHaveBeenCalled();
    expect(completeGrammarSession).not.toHaveBeenCalled();
    expect(startGrammarSession).not.toHaveBeenCalled();
  });

  it("saving the end fails: an error with Retry that saves again", async () => {
    const user = userEvent.setup();
    completeGrammarSession.mockRejectedValueOnce(new Error("offline"));
    open();
    await screen.findByRole("group", { name: en.grammar.drill.choices });
    await user.keyboard("1");
    await user.click(await screen.findByRole("button", { name: en.grammar.drill.next }));
    await user.type(await screen.findByRole("textbox"), "ne pas{Enter}");
    await user.click(await screen.findByRole("button", { name: en.grammar.drill.seeResults }));
    expect(await screen.findByRole("alert")).toHaveTextContent(en.grammar.drill.completeError);
    await waitFor(() => expect(region()).toHaveFocus());
    expect(clearActivity).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: en.common.retry }));
    expect(await screen.findByRole("heading", { name: en.exercise.end.title })).toBeInTheDocument();
    expect(completeGrammarSession).toHaveBeenCalledTimes(2);
    expect(submitGrammarAnswer).toHaveBeenCalledTimes(2);
  });

  describe("opened again, with nothing in this tab", () => {
    // As GET sessions/<id>/ sends them: no answer on a question still open.
    const asked = ({ id, type, prompt, options = [] }, answer = null) => ({ id, type, prompt, options, answer });
    const given = (item, correct = true) => ({
      user_answer: item.correct_answer,
      correct,
      correct_answer: item.correct_answer,
      explanation: item.explanation,
    });
    const open9 = (extra) => ({
      data: { completed: false, session_id: 9, mode: "drill", topic: TOPIC, score: 0, position: 0, ...extra },
    });
    const HALF = open9({ items: [asked(I1, given(I1)), asked(I3), asked(I2)], position: 1, score: 1 });
    const OVER = {
      data: { completed: true, session_id: 9, mode: "drill", topic: TOPIC, result: { ...SUMMARY, xp_earned: undefined } },
    };

    beforeEach(() => sessionStorage.clear());

    it("says it is loading, then goes on at the first question without an answer", async () => {
      const user = userEvent.setup();
      getGrammarSession.mockResolvedValue(HALF);
      open();
      expect(screen.getByRole("status")).toHaveTextContent(en.grammar.drill.loading);
      expect(await screen.findByRole("region", { name: I3.prompt })).toBeInTheDocument();
      expect(getGrammarSession).toHaveBeenCalledWith("9");
      expect(screen.getByRole("heading", { level: 1, name: TOPIC.title })).toBeInTheDocument();
      expect(screen.getByText("1 of 3")).toBeInTheDocument();
      // The right answer and its reason come with the verdict.
      const reply = verdict(false);
      Object.assign(reply.data, { correct_answer: "reçois", explanation: "Une cédille devant o." });
      submitGrammarAnswer.mockResolvedValue(reply);
      await user.type(screen.getByRole("textbox"), "recoit{Enter}");
      expect(await screen.findByText("Une cédille devant o.")).toBeInTheDocument();
      expect(within(region()).getByText("reçois").closest("ins")).not.toBeNull();
      await user.click(screen.getByRole("button", { name: en.grammar.drill.next }));
      expect(await screen.findByRole("region", { name: I2.prompt })).toBeInTheDocument();
    });

    it("a finished drill shows its result, and nothing to answer", async () => {
      getGrammarSession.mockResolvedValue(OVER);
      open();
      expect(await screen.findByRole("heading", { name: en.exercise.end.title })).toBeInTheDocument();
      expect(screen.getByText("2 of 2 right")).toBeInTheDocument();
      expect(screen.getByText("2 of 2")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: en.exercise.end.again })).toBeInTheDocument();
      expect(screen.queryByRole("textbox")).toBeNull();
      expect(completeGrammarSession).not.toHaveBeenCalled();
      expect(markActivity).not.toHaveBeenCalled();
      expect(showToast).not.toHaveBeenCalled();
    });

    it("with every question answered, only the end is left, and it is asked for", async () => {
      const user = userEvent.setup();
      getGrammarSession.mockResolvedValue(open9({ items: [asked(I1, given(I1))], position: null, score: 1 }));
      open();
      expect(await screen.findByText(en.grammar.drill.allAnswered)).toBeInTheDocument();
      expect(completeGrammarSession).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: en.grammar.drill.seeResults }));
      expect(await screen.findByRole("heading", { name: en.exercise.end.title })).toBeInTheDocument();
    });

    it("a load that fails offers Retry, and focus stays on the card", async () => {
      const user = userEvent.setup();
      getGrammarSession.mockRejectedValueOnce(new Error("offline")).mockResolvedValue(
        open9({ items: [asked(I1)] }),
      );
      open();
      expect(await screen.findByRole("alert")).toHaveTextContent(en.grammar.drill.loadError);
      await user.click(screen.getByRole("button", { name: en.common.retry }));
      expect(await screen.findByRole("region", { name: I1.prompt })).toHaveFocus();
      expect(getGrammarSession).toHaveBeenCalledTimes(2);
    });

    it("a drill the server can no longer show offers a new start", async () => {
      const user = userEvent.setup();
      getGrammarSession.mockRejectedValue(refused(410, { code: "not_resumable", mode: "drill", topic: TOPIC }));
      open();
      expect(await screen.findByText(en.grammar.drill.old)).toBeInTheDocument();
      expect(markActivity).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: en.grammar.drill.startNew }));
      expect(await screen.findByRole("region", { name: NEXT.items[0].prompt })).toBeInTheDocument();
      expect(startGrammarSession).toHaveBeenCalledWith({ topicId: 3, mode: "drill" });
      expect(screen.getByText("at /grammar/drill/10")).toBeInTheDocument();
    });

    it("a diagnostic has no topic to go back to", async () => {
      getGrammarSession.mockResolvedValue({ data: { ...OVER.data, mode: "diagnostic", topic: null } });
      open();
      expect(await screen.findByRole("link", { name: en.grammar.drill.backToGrammar })).toHaveAttribute("href", "/grammar");
    });

    it("a drill finished in another tab shows its result here", async () => {
      const user = userEvent.setup();
      sessionStorage.setItem("grammar_session_9", JSON.stringify(SESSION));
      submitGrammarAnswer.mockRejectedValue(refused(400, { code: "session_over" }));
      getGrammarSession.mockResolvedValue(OVER);
      open();
      await user.keyboard("1");
      expect(await screen.findByRole("region", { name: en.exercise.end.title })).toHaveFocus();
    });

    it("started here, it shows without a request; a reload after an answer goes on after it", async () => {
      const user = userEvent.setup();
      sessionStorage.setItem("grammar_session_9", JSON.stringify(SESSION));
      const { unmount } = open();
      await user.keyboard("1");
      await screen.findByText(en.exercise.feedback.right);
      expect(getGrammarSession).not.toHaveBeenCalled();
      unmount();
      getGrammarSession.mockResolvedValue(open9({ items: [asked(I1, given(I1)), asked(I2)], position: 1, score: 1 }));
      open();
      expect(await screen.findByRole("region", { name: I2.prompt })).toBeInTheDocument();
      expect(screen.getByText("1 of 2")).toBeInTheDocument();
    });

    it("a question answered in another tab shows the first answer's verdict, and says so", async () => {
      const user = userEvent.setup();
      sessionStorage.setItem("grammar_session_9", JSON.stringify(SESSION));
      const reply = verdict(false);
      Object.assign(reply.data, { user_answer: "es", already_answered: true, correct_answer: "ai", explanation: "" });
      submitGrammarAnswer.mockResolvedValue(reply);
      open();
      await user.keyboard("1");
      expect(await screen.findByText(en.exercise.feedback.repeat)).toBeInTheDocument();
      expect(screen.getByText(en.exercise.feedback.wrong)).toBeInTheDocument();
      expect(within(region()).getByText("es").closest("del")).not.toBeNull();
      expect(screen.getByText("1 of 2")).toBeInTheDocument();
    });

    it("goes over a question that has its answer already", async () => {
      const user = userEvent.setup();
      getGrammarSession.mockResolvedValue(open9({ items: [asked(I1), asked(I3, given(I3)), asked(I2)], score: 1 }));
      open();
      await screen.findByRole("region", { name: I1.prompt });
      await user.keyboard("1");
      await user.click(await screen.findByRole("button", { name: en.grammar.drill.next }));
      expect(await screen.findByRole("region", { name: I2.prompt })).toBeInTheDocument();
      expect(screen.getByText("2 of 3")).toBeInTheDocument();
    });

    it("a question removed since is in neither count at the end", async () => {
      const user = userEvent.setup();
      sessionStorage.setItem("grammar_session_9", JSON.stringify(SESSION));
      completeGrammarSession.mockResolvedValue({ data: { ...SUMMARY, score: 1, total: 1 } });
      open();
      await playThrough(user);
      expect(screen.getByText("1 of 1 right")).toBeInTheDocument();
      expect(screen.getByText("1 of 1")).toBeInTheDocument();
    });

    it("with no question left at the end, it offers a new drill", async () => {
      const user = userEvent.setup();
      const gone = refused(410, { code: "not_resumable", mode: "drill", topic: TOPIC });
      sessionStorage.setItem("grammar_session_9", JSON.stringify({ ...SESSION, items: [I1] }));
      submitGrammarAnswer.mockRejectedValue(refused(404, { code: "item_gone" }));
      completeGrammarSession.mockRejectedValue(gone);
      getGrammarSession.mockRejectedValue(gone);
      open();
      await user.keyboard("1");
      await user.click(await screen.findByRole("button", { name: en.grammar.drill.seeResults }));
      expect(await screen.findByText(en.grammar.drill.old)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: en.grammar.drill.startNew })).toBeInTheDocument();
    });

    it("once finished here, a reload shows the result too", async () => {
      const user = userEvent.setup();
      sessionStorage.setItem("grammar_session_9", JSON.stringify(SESSION));
      const { unmount } = open();
      await playThrough(user);
      unmount();
      getGrammarSession.mockResolvedValue(OVER);
      open();
      expect(await screen.findByRole("heading", { name: en.exercise.end.title })).toBeInTheDocument();
      expect(completeGrammarSession).toHaveBeenCalledTimes(1);
    });
  });
});
