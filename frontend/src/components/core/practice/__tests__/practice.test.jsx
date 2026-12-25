import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "../../../../i18n";

const authValue = { user: { username: "ada", target_language: "fr" } };
vi.mock("../../../../contexts/AuthContext", () => ({ useAuth: () => authValue }));
vi.mock("../../../../api/core", () => ({
  getToday: vi.fn(),
  getHome: () => new Promise(() => {}),
  answerToday: vi.fn(),
  sendFeedback: vi.fn(),
  saveInterests: vi.fn(),
  getReviewSummary: vi.fn(),
  startReview: vi.fn(),
  listFollowUps: vi.fn(),
  askFollowUp: vi.fn(),
  getFollowUp: vi.fn(),
  answerFollowUp: vi.fn(),
  sendPractice: vi.fn(),
  getPractice: vi.fn(),
}));
vi.mock("../../../../api/media", () => ({ transcribeAudio: vi.fn() }));
// Today's home panels: never answered here, so they stay hidden.
vi.mock("../../../../api/gamification", () => ({ getStats: () => new Promise(() => {}) }));
vi.mock("../../../../api/progress", () => ({ getFlashcardPlan: () => new Promise(() => {}) }));
vi.mock("../../../../api/content", () => ({
  getRandomVocabulary: () => new Promise(() => {}),
  normalizeVocabResponse: () => [],
}));
// A recorder without a microphone: start and stop flip the state, stop gives a
// blob (null when not recording), and the functions are stable like the real hook's.
// `mic.gate` holds the start back (the browser asking for the microphone);
// `mic.live` says whether a recording is running.
const mic = vi.hoisted(() => ({ gate: null, live: false }));
vi.mock("../../../../hooks/useVoiceRecorder", async () => {
  const { useCallback, useRef, useState } = await import("react");
  function useFakeRecorder() {
    const [isRecording, setRecording] = useState(false);
    const on = useRef(false);
    const startRecording = useCallback(async () => {
      if (mic.gate) await mic.gate;
      on.current = true;
      mic.live = true;
      setRecording(true);
    }, []);
    const stopRecording = useCallback(async () => {
      if (!on.current) return null;
      on.current = false;
      mic.live = false;
      setRecording(false);
      return new Blob(["sound"], { type: "audio/webm" });
    }, []);
    return { isRecording, startRecording, stopRecording };
  }
  return { default: useFakeRecorder };
});
vi.mock("../../../AudioPlayButton", () => ({ default: () => null }));

import TodaySession from "../../../../pages/TodaySession";
import WriteItem from "../WriteItem";
import SpeakItem from "../SpeakItem";
import { getPractice, getReviewSummary, getToday, listFollowUps, sendPractice } from "../../../../api/core";
import { transcribeAudio } from "../../../../api/media";
import { dropDrafts, readDraft } from "../../../../lib/sessionDrafts";

const WRITE_PROMPT =
  "Faut-il interdire les voitures dans le centre de Paris ? Écris 3 à 5 phrases. Utilise le subjonctif au moins une fois.";
const SPEAK_PROMPT = "Dis ce que tu ferais si ta ville interdisait les voitures. Utilise le conditionnel.";
const GIVEN = "Je pense que il faut interdire les voitures. Il faut que les gens prennent le vélo.";
const HEARD = "Si ma ville interdisait les voitures, je prendrais le métro.";

const writeItem = (answer = null) => ({ id: "w1", kind: "write", prompt: WRITE_PROMPT, answer });
const speakItem = (answer = null) => ({ id: "s1", kind: "speak", prompt: SPEAK_PROMPT, answer });

const pending = (over = {}) => ({ id: 31, status: "pending", given: GIVEN, mark: null, ...over });
const marked = (over = {}) => ({
  id: 31,
  status: "marked",
  given: GIVEN,
  mark: {
    score: 13,
    level: "B1",
    target_used: true,
    corrections: [
      { original: "que il", corrected: "qu'il", reason: "Elision: que becomes qu' before a vowel.", point: "elision", label_fr: "l'élision" },
      { original: "âgés", corrected: "âgées", reason: "Agreement: personnes is feminine.", point: "accord", label_fr: "accord de l'adjectif" },
      { original: "le vélo", corrected: "à vélo", reason: "Use à with a bicycle.", point: null, label_fr: null },
    ],
  },
  ...over,
});
const itemReply = (item) => ({ data: item });

const flush = () => act(() => vi.advanceTimersByTimeAsync(0));
const wait = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));

const session = (over = {}) => ({
  id: 7,
  date: "2026-12-01",
  status: "full",
  minutes: 12,
  article: null,
  weather: null,
  items: [{ id: "q1", kind: "true_false", prompt: "Le marché ouvre tard." }],
  examples: [],
  practice: [writeItem(), speakItem()],
  steps: [],
  targets: [],
  returning_mistakes: 0,
  ...over,
});

function renderSession() {
  return render(
    <MemoryRouter initialEntries={["/today/session"]}>
      <Routes>
        <Route path="/today/session" element={<TodaySession />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(async () => {
  vi.useFakeTimers();
  mic.gate = null;
  mic.live = false;
  sendPractice.mockReset();
  getPractice.mockReset();
  transcribeAudio.mockReset();
  getToday.mockReset();
  getToday.mockResolvedValue({ data: session() });
  getReviewSummary.mockReset();
  getReviewSummary.mockResolvedValue({
    data: { due: 0, next_due_at: null, has_practised: false, open_review_id: null },
  });
  listFollowUps.mockReset();
  listFollowUps.mockResolvedValue({ data: { followups: [], remaining: 10 } });
  localStorage.clear();
  dropDrafts();
  await i18n.changeLanguage("en");
});

afterEach(() => {
  vi.useRealTimers();
});

describe("Write and speak", () => {
  it("renders prompts and sends text", async () => {
    sendPractice.mockResolvedValue(itemReply(writeItem(pending())));
    renderSession();
    await flush();
    expect(screen.getByRole("heading", { name: "Write" })).toBeInTheDocument();
    expect(screen.getByText("about 5 minutes")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Speak" })).toBeInTheDocument();
    expect(screen.getByText("30 to 60 seconds")).toBeInTheDocument();
    expect(screen.getByText(WRITE_PROMPT)).toHaveAttribute("lang", "fr");
    expect(screen.getByText(SPEAK_PROMPT)).toHaveAttribute("lang", "fr");

    const write = screen.getByRole("region", { name: "Write" });
    const box = within(write).getByRole("textbox", { name: WRITE_PROMPT });
    expect(box).toHaveAttribute("maxLength", "1200");
    const send = within(write).getByRole("button", { name: "Send for marking" });
    fireEvent.change(box, { target: { value: "   Trop court.      " } });
    expect(send).toBeDisabled();
    fireEvent.change(box, { target: { value: `  ${GIVEN}  ` } });
    expect(send).toBeEnabled();
    fireEvent.click(send);
    await flush();
    expect(sendPractice).toHaveBeenCalledWith(7, "w1", { text: GIVEN });
    expect(within(write).queryByRole("textbox")).not.toBeInTheDocument();
    expect(within(write).getByText(GIVEN)).toBeInTheDocument();
    expect(within(write).getByText("Marking your answer...")).toBeInTheDocument();
    // No follow-up panel and no "not useful" toggle on these blocks.
    expect(within(write).queryByRole("button", { name: "Ask" })).not.toBeInTheDocument();
    expect(within(write).queryByRole("button", { name: "Not useful" })).not.toBeInTheDocument();
  });

  it("says why an answer was refused", async () => {
    sendPractice.mockRejectedValue({ response: { status: 400, data: { detail: "too short" } } });
    render(<WriteItem sessionId={7} item={writeItem()} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: GIVEN } });
    fireEvent.click(screen.getByRole("button", { name: "Send for marking" }));
    await flush();
    expect(screen.getByRole("alert")).toHaveTextContent("That answer is too short or too long for this exercise.");
    expect(screen.getByRole("textbox")).toHaveValue(GIVEN);
  });

  it("shows marking then the mark", async () => {
    getPractice
      .mockResolvedValueOnce(itemReply(writeItem(pending())))
      .mockResolvedValueOnce(itemReply(writeItem(marked())));
    render(<WriteItem sessionId={7} item={writeItem(pending())} />);
    expect(screen.getByText(GIVEN)).toBeInTheDocument();
    expect(screen.getByText("Marking your answer...")).toBeInTheDocument();
    await wait(2000);
    expect(getPractice).toHaveBeenCalledWith(31);
    expect(screen.getByText("Marking your answer...")).toBeInTheDocument();
    await wait(2000);
    expect(getPractice).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Marking your answer...")).not.toBeInTheDocument();
    expect(screen.getByText("about B1")).toBeInTheDocument();
    expect(screen.getByText("13/20")).toBeInTheDocument();
    const list = screen.getByRole("list", { name: "Corrections" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(4);
    expect(within(rows[0]).getByText("que il").tagName).toBe("S");
    expect(within(rows[0]).getByText("qu'il")).toHaveClass("text-pen");
    expect(rows[0]).toHaveTextContent("Elision: que becomes qu' before a vowel. (l'élision)");
    expect(within(rows[1]).getByText("accord de l'adjectif")).toHaveAttribute("lang", "fr");
    expect(rows[2]).toHaveTextContent("Use à with a bicycle.");
    expect(rows[2]).not.toHaveTextContent("(");
    expect(within(rows[3]).getByText("Target point used correctly.")).toHaveClass("text-ok");
    // Marked: the polling stops.
    await wait(10000);
    expect(getPractice).toHaveBeenCalledTimes(2);
  });

  it("sets the level in the sans face", () => {
    render(<WriteItem sessionId={7} item={writeItem(marked())} />);
    const level = screen.getByText("about B1");
    expect(level).not.toHaveClass("font-editorial");
    expect(level).toHaveClass("font-sans", "text-accent-strong");
  });

  it("names the target point on the used line", () => {
    const item = { ...writeItem(marked()), target: { key: "subj", label_fr: "le subjonctif présent" } };
    render(<WriteItem sessionId={7} item={item} />);
    const line = screen.getByText("le subjonctif présent");
    expect(line).toHaveAttribute("lang", "fr");
    expect(line.parentElement).toHaveClass("text-ok");
    expect(line.parentElement).toHaveTextContent("Target point used correctly. (le subjonctif présent)");
  });

  it("hides the used line when a correction names the target", () => {
    const item = { ...writeItem(marked()), target: { key: "elision", label_fr: "l'élision" } };
    render(<WriteItem sessionId={7} item={item} />);
    expect(screen.queryByText(/Target point used correctly/)).not.toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Corrections" })).getAllByRole("listitem")).toHaveLength(3);
  });

  it("counts one character in the singular", () => {
    render(<WriteItem sessionId={7} item={writeItem()} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: " a " } });
    expect(screen.getByText("1 character, from 20 to 1,200")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "ab" } });
    expect(screen.getByText("2 characters, from 20 to 1,200")).toBeInTheDocument();
  });

  it("stops the recorder when the block leaves during the microphone prompt", async () => {
    let allow;
    mic.gate = new Promise((resolve) => {
      allow = resolve;
    });
    const view = render(<SpeakItem sessionId={7} item={speakItem()} />);
    fireEvent.click(screen.getByRole("button", { name: "Record" }));
    await flush();
    expect(mic.live).toBe(false);
    view.unmount();
    allow();
    await flush();
    expect(mic.live).toBe(false);
  });

  it("stops the recorder when the block leaves mid-recording", async () => {
    const view = render(<SpeakItem sessionId={7} item={speakItem()} />);
    fireEvent.click(screen.getByRole("button", { name: "Record" }));
    await flush();
    expect(mic.live).toBe(true);
    view.unmount();
    await flush();
    expect(mic.live).toBe(false);
  });

  it("shows no target line when the target was not used", () => {
    render(<WriteItem sessionId={7} item={writeItem(marked({ mark: { ...marked().mark, target_used: false } }))} />);
    expect(screen.queryByText("Target point used correctly.")).not.toBeInTheDocument();
  });

  it("pending after two minutes", async () => {
    getPractice.mockResolvedValue(itemReply(writeItem(pending())));
    render(<WriteItem sessionId={7} item={writeItem(pending())} />);
    await wait(118000);
    expect(screen.getByText("Marking your answer...")).toBeInTheDocument();
    await wait(2000);
    expect(
      screen.getByText("We could not mark this yet. It will be marked later; come back to this sheet."),
    ).toBeInTheDocument();
    expect(screen.queryByText("Marking your answer...")).not.toBeInTheDocument();
    const calls = getPractice.mock.calls.length;
    await wait(20000);
    expect(getPractice.mock.calls.length).toBe(calls);
  });

  it("polls again when the sheet is opened again", async () => {
    getPractice.mockResolvedValue(itemReply(writeItem(pending())));
    const first = render(<WriteItem sessionId={7} item={writeItem(pending())} />);
    await wait(120000);
    first.unmount();
    getPractice.mockClear();
    getPractice.mockResolvedValueOnce(itemReply(writeItem(marked())));
    render(<WriteItem sessionId={7} item={writeItem(pending())} />);
    expect(screen.getByText("Marking your answer...")).toBeInTheDocument();
    await wait(2000);
    expect(getPractice).toHaveBeenCalledTimes(1);
    expect(screen.getByText("about B1")).toBeInTheDocument();
  });

  it("skip shows nothing to send", async () => {
    sendPractice.mockResolvedValue(
      itemReply(writeItem({ id: 32, status: "skipped", given: "", mark: null })),
    );
    render(<WriteItem sessionId={7} item={writeItem()} />);
    fireEvent.click(screen.getByRole("button", { name: "Not today" }));
    await flush();
    expect(sendPractice).toHaveBeenCalledWith(7, "w1", { skip: true });
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Send for marking" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Not today" })).not.toBeInTheDocument();
    expect(screen.getByText("Not today. Nothing was sent.")).toBeInTheDocument();
    expect(screen.queryByText("Marking your answer...")).not.toBeInTheDocument();
    await wait(5000);
    expect(getPractice).not.toHaveBeenCalled();
  });

  it("speak shows transcript and record again", async () => {
    transcribeAudio.mockResolvedValue({ data: { transcription: `  ${HEARD} ` } });
    sendPractice.mockResolvedValue(itemReply(speakItem(pending({ id: 40, given: HEARD }))));
    render(<SpeakItem sessionId={7} item={speakItem()} />);
    expect(screen.getByText(SPEAK_PROMPT)).toHaveAttribute("lang", "fr");
    fireEvent.click(screen.getByRole("button", { name: "Record" }));
    await flush();
    expect(screen.getByText("Recording 0:00")).toBeInTheDocument();
    await wait(24000);
    expect(screen.getByText("Recording 0:24")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await flush();
    expect(transcribeAudio).toHaveBeenCalledTimes(1);
    expect(screen.getByText("What we heard:")).toBeInTheDocument();
    expect(screen.getByText(HEARD)).toHaveAttribute("lang", "fr");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send for marking" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Not today" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Record again" }));
    await flush();
    expect(screen.queryByText(HEARD)).not.toBeInTheDocument();
    expect(screen.getByText("Recording 0:00")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Send for marking" }));
    await flush();
    expect(sendPractice).toHaveBeenCalledWith(7, "s1", { text: HEARD });
    expect(screen.getByText(HEARD)).toBeInTheDocument();
    expect(screen.getByText("Marking your answer...")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Record again" })).not.toBeInTheDocument();
  });

  // A recording made on a mount that then leaves, before or after its transcript came.
  const say = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Record" }));
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await flush();
  };

  it("keeps a transcript not sent yet until the learner is back, and drops it once sent", async () => {
    transcribeAudio.mockResolvedValue({ data: { transcription: HEARD } });
    sendPractice.mockResolvedValue(itemReply(speakItem(pending({ id: 40, given: HEARD }))));
    const first = render(<SpeakItem sessionId={7} item={speakItem()} />);
    await say();
    first.unmount();
    const second = render(<SpeakItem sessionId={7} item={speakItem()} />);
    expect(screen.getByText(HEARD)).toBeInTheDocument();
    // Arriving on the page is not a reason to take the focus.
    expect(document.body).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Record again" }));
    await flush();
    expect(readDraft(7, "s1")).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await flush();
    expect(readDraft(7, "s1")).toBe(HEARD);
    fireEvent.click(screen.getByRole("button", { name: "Send for marking" }));
    await flush();
    expect(readDraft(7, "s1")).toBe("");
    second.unmount();
  });

  it("keeps a transcript that arrives after the learner left, but not after a sign-out", async () => {
    let write;
    transcribeAudio.mockImplementation(() => new Promise((resolve) => (write = () => resolve({ data: { transcription: HEARD } }))));
    const first = render(<SpeakItem sessionId={7} item={speakItem()} />);
    await say();
    first.unmount();
    write();
    await flush();
    expect(readDraft(7, "s1")).toBe(HEARD);
    dropDrafts();
    const second = render(<SpeakItem sessionId={7} item={speakItem()} />);
    await say();
    second.unmount();
    dropDrafts();
    write();
    await flush();
    expect(readDraft(7, "s1")).toBe("");
  });

  it("keeps the text when sending it fails", async () => {
    sendPractice.mockRejectedValue(new Error("down"));
    render(<WriteItem sessionId={7} item={writeItem()} />);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: GIVEN } });
    fireEvent.click(screen.getByRole("button", { name: "Send for marking" }));
    await flush();
    expect(readDraft(7, "w1")).toBe(GIVEN);
  });

  it("stops recording at 90 seconds", async () => {
    transcribeAudio.mockResolvedValue({ data: { transcription: HEARD } });
    render(<SpeakItem sessionId={7} item={speakItem()} />);
    fireEvent.click(screen.getByRole("button", { name: "Record" }));
    await flush();
    await wait(89000);
    expect(transcribeAudio).not.toHaveBeenCalled();
    expect(screen.getByText("Recording 1:29")).toBeInTheDocument();
    await wait(1000);
    await flush();
    expect(transcribeAudio).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Stop" })).not.toBeInTheDocument();
    expect(screen.getByText(HEARD)).toBeInTheDocument();
  });

  it("empty transcript asks to record again", async () => {
    transcribeAudio.mockResolvedValue({ data: { transcription: "   " } });
    render(<SpeakItem sessionId={7} item={speakItem()} />);
    fireEvent.click(screen.getByRole("button", { name: "Record" }));
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await flush();
    expect(screen.getByRole("alert")).toHaveTextContent("We could not hear anything. Please record again.");
    expect(screen.queryByRole("button", { name: "Send for marking" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Record" })).toBeInTheDocument();
  });

  it("a failed transcription asks to record again", async () => {
    transcribeAudio.mockRejectedValue({ response: { status: 503 } });
    render(<SpeakItem sessionId={7} item={speakItem()} />);
    fireEvent.click(screen.getByRole("button", { name: "Record" }));
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await flush();
    expect(screen.getByRole("alert")).toHaveTextContent("We could not hear anything. Please record again.");
  });

  it("too many recordings says so", async () => {
    transcribeAudio.mockRejectedValue({ response: { status: 429 } });
    render(<SpeakItem sessionId={7} item={speakItem()} />);
    fireEvent.click(screen.getByRole("button", { name: "Record" }));
    await flush();
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await flush();
    expect(screen.getByRole("alert")).toHaveTextContent("Too many recordings for now, try again later.");
  });

  it("old session without practice renders no blocks", async () => {
    getToday.mockResolvedValue({ data: session({ practice: [] }) });
    const view = renderSession();
    await flush();
    expect(screen.getByRole("heading", { name: "Practice" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Write" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Speak" })).not.toBeInTheDocument();
    view.unmount();
    const { practice, ...older } = session();
    expect(practice).toHaveLength(2);
    getToday.mockResolvedValue({ data: older });
    renderSession();
    await flush();
    expect(screen.getByRole("heading", { name: "Practice" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Write" })).not.toBeInTheDocument();
  });

  it("French strings", async () => {
    await i18n.changeLanguage("fr");
    getToday.mockResolvedValue({
      data: session({ practice: [writeItem(marked()), speakItem()] }),
    });
    renderSession();
    await flush();
    const write = screen.getByRole("region", { name: "Écrire" });
    expect(within(write).getByText("environ 5 minutes")).toBeInTheDocument();
    expect(within(write).getByText("environ B1")).toBeInTheDocument();
    expect(within(write).getByRole("list", { name: "Corrections" })).toBeInTheDocument();
    expect(within(write).getByText("Point visé bien utilisé.")).toBeInTheDocument();
    expect(within(write).getByText("environ B1")).not.toHaveClass("font-editorial");
    const speak = screen.getByRole("region", { name: "Parler" });
    expect(within(speak).getByText("30 à 60 secondes")).toBeInTheDocument();
    expect(within(speak).getByRole("button", { name: "Enregistrer" })).toBeInTheDocument();
    expect(within(speak).getByRole("button", { name: "Pas aujourd'hui" })).toBeInTheDocument();
  });
});

describe("French strings speak to the learner as tu", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("fr");
  });

  it("marking, pending, errors and the hint", async () => {
    getPractice.mockResolvedValue(itemReply(writeItem(pending())));
    render(<WriteItem sessionId={7} item={writeItem(pending())} />);
    expect(screen.getByText("Correction de ta réponse...")).toBeInTheDocument();
    await wait(120000);
    expect(
      screen.getByText(
        "Nous n'avons pas encore pu corriger cette réponse. Elle sera corrigée plus tard ; reviens sur cette feuille.",
      ),
    ).toBeInTheDocument();
    const bank = i18n.getResourceBundle("fr", "translation").today;
    const added = JSON.stringify([bank.write, bank.speak, bank.mark]);
    expect(added).not.toMatch(/\b(vous|votre|vos)\b|ez\b/i);
    expect(bank.mark.yourWords).toBe("Tes mots : ");
    expect(i18n.t("today.write.hint", { count: 1 })).toBe("1 caractère, de 20 à 1 200");
    expect(i18n.t("today.write.hint", { count: 30 })).toBe("30 caractères, de 20 à 1 200");
  });
});
