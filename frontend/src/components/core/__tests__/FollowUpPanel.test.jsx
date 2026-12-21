import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../../i18n";

vi.mock("../../../api/core", () => ({
  askFollowUp: vi.fn(),
  getFollowUp: vi.fn(),
  answerFollowUp: vi.fn(),
  listFollowUps: vi.fn(),
}));
vi.mock("../../AudioPlayButton", () => ({ default: () => null }));

import FollowUpPanel from "../FollowUpPanel";
import { answerFollowUp, askFollowUp, getFollowUp } from "../../../api/core";

const payload = (over = {}) => ({
  id: 42,
  item_id: "q1",
  kind: "ask",
  question: "Why not la here?",
  hint: true,
  status: "done",
  steps: [],
  answer: "",
  blocks: [],
  practice: [],
  remaining: 7,
  ...over,
});
const reply = (over) => ({ data: payload(over) });

const flush = () => act(() => vi.advanceTimersByTimeAsync(0));
const wait = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));

function renderPanel(props = {}) {
  const all = {
    sessionKind: "daily",
    sessionId: 7,
    itemId: "q1",
    answered: false,
    threads: [],
    remaining: 8,
    onRemaining: vi.fn(),
    ...props,
  };
  const view = render(
    <MemoryRouter>
      <FollowUpPanel {...all} />
    </MemoryRouter>,
  );
  const rerender = (next) =>
    view.rerender(
      <MemoryRouter>
        <FollowUpPanel {...all} {...next} />
      </MemoryRouter>,
    );
  return { ...view, rerender, props: all };
}

const open = () => fireEvent.click(screen.getByRole("button", { name: "Ask" }));

async function ask(text = "Why not la here?") {
  open();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Ask" }));
  await flush();
}

const announced = () => document.querySelector("[aria-live='polite']").textContent;
const FAILED = "Could not answer right now. Try again in a minute.";
// The visible failure line (the live region says it too).
const failureLine = () => screen.queryAllByText(FAILED).find((el) => !el.hasAttribute("aria-live"));

beforeEach(async () => {
  vi.useFakeTimers();
  askFollowUp.mockReset();
  getFollowUp.mockReset();
  answerFollowUp.mockReset();
  await i18n.changeLanguage("en");
});

afterEach(() => {
  vi.useRealTimers();
});

describe("FollowUpPanel", () => {
  it("opens under the question and sends the question", async () => {
    askFollowUp.mockResolvedValue(reply({ answer: "Look at the noun." }));
    renderPanel();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    open();
    const input = screen.getByRole("textbox");
    expect(input).toHaveFocus();
    expect(input).toHaveAttribute("maxLength", "300");
    fireEvent.change(input, { target: { value: "  Why not la here?  " } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await flush();
    expect(askFollowUp).toHaveBeenCalledWith({
      session_kind: "daily",
      session_id: 7,
      item_id: "q1",
      kind: "ask",
      question: "Why not la here?",
    });
    await import("../../ui/ReadingMarkdownImpl"); // the markdown renderer loads on demand
    await flush();
    expect(screen.getByText("Look at the noun.")).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("");
  });

  it("never sends a blank question", async () => {
    renderPanel();
    open();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    await flush();
    expect(askFollowUp).not.toHaveBeenCalled();
  });

  it("shows the hint notice only on a question not answered yet", () => {
    const { rerender } = renderPanel();
    open();
    const hint = /you have not answered yet, so no answer is given/;
    expect(screen.getByText(hint)).toBeInTheDocument();
    rerender({ answered: true });
    expect(screen.queryByText(hint)).not.toBeInTheDocument();
  });

  it("shows no hint notice for the text", () => {
    renderPanel({ itemId: null });
    open();
    expect(screen.queryByText(/you have not answered yet/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Three more like this" })).not.toBeInTheDocument();
  });

  it("shows the steps as they arrive, across polls", async () => {
    askFollowUp.mockResolvedValue(reply({ status: "pending" }));
    getFollowUp
      .mockResolvedValueOnce(
        reply({
          status: "running",
          steps: [
            { tool: "dictionary", arg: "jardin", done: true },
            { tool: "my_mistakes", arg: "articles", done: false },
          ],
        }),
      )
      .mockResolvedValueOnce(
        reply({
          status: "done",
          steps: [
            { tool: "dictionary", arg: "jardin", done: true },
            { tool: "my_mistakes", arg: "articles", done: true, count: 3 },
            { tool: "session_text", arg: "", done: true },
          ],
          answer: "Jardin is a masculine noun.",
          remaining: 6,
        }),
      );
    const { props } = renderPanel();
    await ask();
    expect(announced()).toBe("Working on it");
    expect(screen.queryByText(/in the dictionary/)).not.toBeInTheDocument();

    await wait(1000);
    expect(getFollowUp).toHaveBeenCalledWith(42);
    const steps = screen.getByRole("list", { name: "Steps" });
    const lines = within(steps).getAllByRole("listitem");
    expect(lines.map((li) => li.textContent)).toEqual([
      "Looked up \"jardin\" in the dictionary",
      "In progress: Checked your mistakes on articles",
    ]);
    expect(lines[0].querySelector("svg")).not.toBeNull();
    expect(lines[1].querySelector("svg")).toBeNull();
    expect(screen.queryByText("Jardin is a masculine noun.")).not.toBeInTheDocument();

    await wait(1000);
    expect(within(steps).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Looked up \"jardin\" in the dictionary",
      "Checked your mistakes on articles: 3 this week",
      "Read today's text",
    ]);
    expect(screen.getByText("Jardin is a masculine noun.")).toBeInTheDocument();
    expect(announced()).toBe("Answer ready");
    expect(props.onRemaining).toHaveBeenLastCalledWith(6);
  });

  it("names a failed look-up without its arguments", async () => {
    askFollowUp.mockResolvedValue(
      reply({ steps: [{ tool: "error", arg: "dictionary", done: true, ok: false }], answer: "Here." }),
    );
    renderPanel();
    await ask();
    expect(screen.getByText("A look-up did not work")).toBeInTheDocument();
  });

  it("marks failed, declined and unfinished steps without a tick", async () => {
    askFollowUp.mockResolvedValue(
      reply({
        status: "failed",
        steps: [
          { tool: "dictionary", arg: "jardin", done: true },
          { tool: "dictionary", arg: "neige", done: true, ok: false },
          { tool: "error", arg: "weather", done: true, ok: false },
          { tool: "conjugate", arg: "aller", done: false },
        ],
      }),
    );
    renderPanel();
    await ask();
    const lines = within(screen.getByRole("list", { name: "Steps" })).getAllByRole("listitem");
    expect(lines[0].querySelector("svg")).not.toBeNull();
    for (const line of lines.slice(1)) {
      expect(line.querySelector("svg")).toBeNull();
      expect(line.querySelector("[data-mark='dash']")).not.toBeNull();
      expect(line.querySelector(".rounded-full")).toBeNull();
      expect(line.textContent).not.toMatch(/In progress/);
    }
    expect(lines.map((li) => li.textContent)).toEqual([
      "Looked up \"jardin\" in the dictionary",
      "No result: Looked up \"neige\" in the dictionary",
      "No result: A look-up did not work",
      "Not finished: Looked up how to conjugate \"aller\"",
    ]);
    expect(document.body.textContent).not.toMatch(/\p{Extended_Pictographic}|\u2014/u);
  });

  it("reads a running unknown tool as a look-up, not a failure", async () => {
    askFollowUp.mockResolvedValue(reply({ status: "running", steps: [{ tool: "weather", arg: "", done: false }] }));
    getFollowUp.mockResolvedValue(reply({ status: "running", steps: [{ tool: "weather", arg: "", done: false }] }));
    renderPanel();
    await ask();
    const line = within(screen.getByRole("list", { name: "Steps" })).getByRole("listitem");
    expect(line.textContent).toBe("In progress: Looked something up");
    expect(line.querySelector(".rounded-full")).not.toBeNull();
  });

  it("names each tool plainly when its argument is hidden", async () => {
    askFollowUp.mockResolvedValue(
      reply({
        steps: [
          { tool: "dictionary", arg: "", done: true },
          { tool: "conjugate", arg: "", done: true },
          { tool: "map_point", arg: "", done: true },
          { tool: "my_mistakes", arg: "", done: true, count: 2 },
          { tool: "session_text", arg: "", done: true },
        ],
      }),
    );
    renderPanel();
    await ask();
    const lines = within(screen.getByRole("list", { name: "Steps" })).getAllByRole("listitem");
    expect(lines.map((li) => li.textContent)).toEqual([
      "Looked a word up in the dictionary",
      "Looked up how a verb conjugates",
      "Read the notes on a point",
      "Checked your mistakes: 2 this week",
      "Read today's text",
    ]);
  });

  it("renders the answer's markdown", async () => {
    askFollowUp.mockResolvedValue(reply({ answer: "Use **le** here, *not* la." }));
    renderPanel();
    await ask();
    expect(screen.getByText("le").tagName).toBe("STRONG");
    expect(screen.getByText("not").tagName).toBe("EM");
    expect(screen.queryByText(/\*\*/)).not.toBeInTheDocument();
  });

  it("renders the answer and its cards", async () => {
    askFollowUp.mockResolvedValue(
      reply({
        answer: "Jardin is masculine.",
        blocks: [{ type: "vocab_card", french: "le jardin", english: "garden" }],
      }),
    );
    renderPanel();
    await ask();
    expect(screen.getByText("Jardin is masculine.")).toBeInTheDocument();
    expect(screen.getByText("le jardin")).toBeInTheDocument();
    expect(screen.getByText("garden")).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\p{Extended_Pictographic}|\u2014/u);
  });

  it("asks for three more and answers them in place", async () => {
    askFollowUp.mockResolvedValue(
      reply({
        kind: "more",
        question: "Three more questions like this one, please.",
        practice: [{ id: 1, kind: "mcq", prompt: "Choisis : ___ arbre", options: ["le", "l'"], lang: "fr" }],
      }),
    );
    answerFollowUp.mockResolvedValue({
      data: { correct: true, expected: "l'", explanation: "Arbre starts with a vowel." },
    });
    renderPanel({ answered: true });
    open();
    fireEvent.click(screen.getByRole("button", { name: "Three more like this" }));
    await flush();
    expect(askFollowUp).toHaveBeenCalledWith({
      session_kind: "daily",
      session_id: 7,
      item_id: "q1",
      kind: "more",
    });
    expect(screen.queryByText("Three more questions like this one, please.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "l'" }));
    await flush();
    expect(answerFollowUp).toHaveBeenCalledWith(42, "1", "l'");
    expect(screen.getByText("Arbre starts with a vowel.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "le" })).not.toBeInTheDocument();
  });

  it("shows how many questions are left, from every payload", async () => {
    askFollowUp.mockResolvedValue(reply({ remaining: 7 }));
    const { props, rerender } = renderPanel({ remaining: 8 });
    open();
    expect(screen.getByText("8 of 10 questions left today")).toBeInTheDocument();
    await ask();
    expect(props.onRemaining).toHaveBeenCalledWith(7);
    rerender({ remaining: 7 });
    expect(screen.getByText("7 of 10 questions left today")).toBeInTheDocument();
  });

  it("at 0 points to the Assistant instead of the input", () => {
    renderPanel({ remaining: 0 });
    open();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Three more like this" })).not.toBeInTheDocument();
    expect(screen.getByText(/No questions left today\./)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "The Assistant is open for anything else." })).toHaveAttribute(
      "href",
      "/assistant",
    );
  });

  it("says another answer is on its way on a 429 running", async () => {
    askFollowUp.mockRejectedValue({
      response: { status: 429, data: { detail: "A follow-up is already running.", code: "running" } },
    });
    const { props } = renderPanel();
    await ask();
    const BUSY = "Another answer is still on its way. Ask again when it is ready.";
    expect(screen.getAllByText(BUSY).find((el) => !el.hasAttribute("aria-live"))).toBeInTheDocument();
    expect(failureLine()).toBeUndefined();
    expect(announced()).toBe(BUSY);
    expect(props.onRemaining).not.toHaveBeenCalled();
  });

  it("shows the failure line when asking fails", async () => {
    askFollowUp.mockRejectedValue({ response: { status: 500, data: {} } });
    renderPanel();
    await ask();
    expect(failureLine()).toBeInTheDocument();
    expect(announced()).toBe(FAILED);
  });

  it("goes to 0 left when the day's limit is reached", async () => {
    askFollowUp.mockRejectedValue({
      response: { status: 429, data: { detail: "Used.", code: "daily_limit" } },
    });
    const { props } = renderPanel();
    await ask();
    expect(props.onRemaining).toHaveBeenCalledWith(0);
  });

  it("shows the failure line when the follow-up failed", async () => {
    askFollowUp.mockResolvedValue(reply({ status: "pending" }));
    getFollowUp.mockResolvedValue(reply({ status: "failed" }));
    renderPanel();
    await ask();
    await wait(1000);
    expect(failureLine()).toBeInTheDocument();
  });

  it("stops polling once the answer is done", async () => {
    askFollowUp.mockResolvedValue(reply({ status: "pending" }));
    getFollowUp.mockResolvedValue(reply({ status: "done", answer: "Done." }));
    renderPanel();
    await ask();
    await wait(1000);
    expect(getFollowUp).toHaveBeenCalledTimes(1);
    await wait(5000);
    expect(getFollowUp).toHaveBeenCalledTimes(1);
  });

  it("gives up after 90 seconds with the failure line", async () => {
    askFollowUp.mockResolvedValue(reply({ status: "pending" }));
    getFollowUp.mockResolvedValue(reply({ status: "running" }));
    renderPanel();
    await ask();
    await wait(89000);
    expect(failureLine()).toBeUndefined();
    await wait(2000);
    expect(failureLine()).toBeInTheDocument();
    const calls = getFollowUp.mock.calls.length;
    await wait(5000);
    expect(getFollowUp).toHaveBeenCalledTimes(calls);
  });

  it("stops polling when it unmounts", async () => {
    askFollowUp.mockResolvedValue(reply({ status: "pending" }));
    getFollowUp.mockResolvedValue(reply({ status: "running" }));
    const { unmount } = renderPanel();
    await ask();
    await wait(1000);
    const calls = getFollowUp.mock.calls.length;
    unmount();
    await wait(5000);
    expect(getFollowUp).toHaveBeenCalledTimes(calls);
  });

  it("follows a thread still running when the session opens", async () => {
    getFollowUp.mockResolvedValue(
      reply({ id: 3, question: "Why vais?", status: "done", steps: [{ tool: "conjugate", arg: "aller", done: true }] }),
    );
    renderPanel({ threads: [payload({ id: 3, status: "running", question: "Why vais?" })] });
    await wait(1000);
    expect(getFollowUp).toHaveBeenCalledWith(3);
    expect(screen.getByText("Looked up how to conjugate \"aller\"")).toBeInTheDocument();
    await wait(5000);
    expect(getFollowUp).toHaveBeenCalledTimes(1);
  });

  it("gives up on a thread found running when it never answers", async () => {
    getFollowUp.mockRejectedValue(new Error("offline"));
    renderPanel({ threads: [payload({ id: 3, status: "running", question: "Why vais?" })] });
    await wait(89000);
    expect(failureLine()).toBeUndefined();
    await wait(2000);
    expect(failureLine()).toBeInTheDocument();
    expect(screen.getByText(/Why vais\?/)).toBeInTheDocument();
    const calls = getFollowUp.mock.calls.length;
    await wait(5000);
    expect(getFollowUp).toHaveBeenCalledTimes(calls);
  });

  it("shows earlier threads collapsed", () => {
    renderPanel({
      threads: [
        payload({ id: 1, question: "Why le?", answer: "Because jardin is masculine." }),
        payload({ id: 2, question: "Simpler please", answer: "Jardin takes le." }),
      ],
    });
    const summary = screen.getByText("2 questions asked");
    const details = summary.closest("details");
    expect(details).not.toHaveAttribute("open");
    expect(within(details).getByText(/Why le\?/)).toBeInTheDocument();
    expect(within(details).getByText("Jardin takes le.")).toBeInTheDocument();
  });
});
