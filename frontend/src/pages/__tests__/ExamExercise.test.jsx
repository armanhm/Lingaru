import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";
import { keyPaths } from "../../test/localeKeys";
import { shellRoute } from "../../test/routeTable";
import CE_SESSION from "../../kit/fixtures/examSession.json";

const showToast = vi.hoisted(() => vi.fn());
// The microphone stands in: start and stop are what a test makes them.
const voice = vi.hoisted(() => ({ start: vi.fn(), stop: vi.fn() }));

vi.mock("../../api/examPrep", async (importOriginal) => {
  const real = await importOriginal();
  return {
    ExamGradingPollError: real.ExamGradingPollError,
    submitExamResponse: vi.fn(),
    pollExamGrading: vi.fn(),
    completeExamSession: vi.fn(),
    startExamSession: vi.fn(),
    startExamTraining: vi.fn(),
    getExamPracticeSession: vi.fn(),
  };
});
vi.mock("../../api/media", () => ({ generateTTS: vi.fn(), transcribeAudio: vi.fn() }));
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => ({ showToast }) }));
vi.mock("../../hooks/useVoiceRecorder", async () => {
  const { useState } = await import("react");
  return {
    default: function useVoiceRecorder() {
      const [isRecording, setRecording] = useState(false);
      return {
        isRecording,
        startRecording: async () => {
          await voice.start();
          setRecording(true);
        },
        stopRecording: async () => {
          setRecording(false);
          return voice.stop();
        },
      };
    },
  };
});

import {
  ExamGradingPollError,
  completeExamSession,
  getExamPracticeSession,
  pollExamGrading,
  startExamSession,
  startExamTraining,
  submitExamResponse,
} from "../../api/examPrep";
import { generateTTS, transcribeAudio } from "../../api/media";
import { frenchSpaces } from "../../lib/text";
import ExamExercise from "../ExamExercise";

const X = en.examPrep.exercise;
const fill = (template, values) => template.replace(/\{\{(\w+)\}\}/g, (_, k) => String(values[k]));

const Q1 = CE_SESSION.exercises[0].content.questions[0];
const Q2 = CE_SESSION.exercises[0].content.questions[1];
const Q3 = CE_SESSION.exercises[1].content.questions[0];

const writing = (id, title) => ({
  id,
  title,
  section: "EE",
  cefr_level: "B1",
  content: {
    prompt_fr: "Écris un message à ton ami Malik pour l'inviter à la fête du quartier.",
    prompt_en: "Write a message to your friend Malik inviting him to the neighbourhood party.",
    word_limit: 120,
  },
  time_limit_seconds: 0,
});
const EE_SESSION = {
  session_id: 41,
  section: "EE",
  cefr_level: "B1",
  mode: "practice",
  time_limit_seconds: 0,
  exercises: [writing(501, "Une invitation"), writing(502, "Une lettre au voisin")],
};
const EO_SESSION = {
  session_id: 41,
  section: "EO",
  cefr_level: "B1",
  mode: "practice",
  time_limit_seconds: 0,
  exercises: [
    {
      id: 601,
      title: "Ton quartier",
      section: "EO",
      cefr_level: "B1",
      content: {
        prompt_fr: "Présente ton quartier en une minute.",
        prompt_en: "Present your neighbourhood in one minute.",
        duration_seconds: 60,
      },
      time_limit_seconds: 0,
    },
  ],
};
const CO_SESSION = {
  session_id: 41,
  section: "CO",
  cefr_level: "A2",
  mode: "practice",
  time_limit_seconds: 0,
  exercises: [
    {
      id: 701,
      title: "À la gare",
      section: "CO",
      cefr_level: "A2",
      content: {
        passage_fr: "Le train pour Lyon partira du quai trois à dix heures.",
        audio_url: "/media/exam/co-701.mp3",
        questions: [{ prompt: "D'où part le train ?", options: ["Du quai un", "Du quai trois"] }],
      },
      time_limit_seconds: 0,
    },
  ],
};
const NEXT_SESSION = {
  ...CE_SESSION,
  session_id: 42,
  exercises: [
    {
      ...CE_SESSION.exercises[1],
      id: 303,
      content: { ...CE_SESSION.exercises[1].content, questions: [{ prompt: "Qui ferme la bibliothèque ?", options: ["La mairie", "Malik"] }] },
    },
  ],
};

const DONE = {
  status: "done",
  grading: {
    score: 14,
    max_score: 20,
    grammar_score: 4,
    vocabulary_score: null,
    coherence_score: 3,
    task_score: 4,
    spelling_score: 3,
    feedback_en: "A clear invitation.",
    errors: [{ original: "je suis allé", corrected: "je suis allée", explanation: "Accord." }],
    corrected_text: "Salut Malik, je suis allée au marché.",
  },
};

// No sound in tests: an Audio that records what is asked of it.
const sounds = [];
class FakeAudio {
  constructor(src) {
    this.src = src;
    this.play = vi.fn(() => Promise.resolve());
    this.pause = vi.fn();
    sounds.push(this);
  }
}

function Probe() {
  const location = useLocation();
  return <p data-testid="probe">{location.pathname + location.search}</p>;
}

function seed(session) {
  sessionStorage.setItem(`exam_session_${session.session_id}`, JSON.stringify(session));
}

function open(section = "CE", id = 41) {
  return render(
    <MemoryRouter initialEntries={[`/exam-prep/${section}`, `/exam-prep/${section}/${id}`]} initialIndex={1}>
      <Routes>
        <Route path="/exam-prep/:section/:sessionId" element={<ExamExercise />} />
        <Route path="*" element={<p>elsewhere</p>} />
      </Routes>
      <Probe />
    </MemoryRouter>,
  );
}

const probe = () => screen.getByTestId("probe").textContent;
// The French of the page, as it is shown: a no-break space before each ? or :.
const shown = (text) => frenchSpaces(text, "fr");
const card = (name) => screen.getByRole("region", { name: shown(name) });
const choices = () => within(screen.getByRole("group", { name: X.choices })).getAllByRole("button");

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const refused = (status, data) => Object.assign(new Error("refused"), { response: { status, data } });
const right = (option) => ({ data: { is_correct: true, score: 1, max_score: 1, correct_answer: option, explanation: "" } });

// Answers the three CE questions: the first two right, the last wrong.
async function playThroughCE(user) {
  submitExamResponse
    .mockResolvedValueOnce(right(Q1.options[0]))
    .mockResolvedValueOnce(right(Q2.options[1]))
    .mockResolvedValueOnce({ data: { is_correct: false, correct_answer: Q3.options[2], explanation: "Jeudi." } });
  await user.keyboard("1");
  await screen.findByRole("button", { name: X.continue });
  await user.keyboard("{Enter}");
  await screen.findByRole("region", { name: shown(Q2.prompt) });
  await user.keyboard("2");
  await screen.findByRole("button", { name: X.nextExercise });
  await user.keyboard("{Enter}");
  await screen.findByRole("region", { name: shown(Q3.prompt) });
  await user.keyboard("1");
  await user.click(await screen.findByRole("button", { name: X.seeResults }));
}

beforeEach(async () => {
  await i18n.changeLanguage("en");
  vi.clearAllMocks();
  sessionStorage.clear();
  sounds.length = 0;
  vi.stubGlobal("Audio", FakeAudio);
  seed(CE_SESSION);
  submitExamResponse.mockResolvedValue(right(Q1.options[0]));
  pollExamGrading.mockResolvedValue(structuredClone(DONE));
  completeExamSession.mockResolvedValue({ data: { percentage: 75, cefr_estimate: "B1", xp_earned: 20 } });
  startExamSession.mockResolvedValue({ data: structuredClone(NEXT_SESSION) });
  generateTTS.mockResolvedValue({ data: { audio_url: "/media/tts/passage.mp3" } });
  getExamPracticeSession.mockRejectedValue(refused(404, { code: "session_not_found" }));
  transcribeAudio.mockResolvedValue({ data: { transcription: "Mon quartier est calme." } });
  voice.start.mockResolvedValue(undefined);
  voice.stop.mockResolvedValue(new Blob(["voice"]));
});
afterEach(async () => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await i18n.changeLanguage("en");
});

describe("ExamExercise", () => {
  it("is an exercise on the sky in focus", () => {
    expect(shellRoute("exam-prep/:section/:sessionId")).toEqual({
      element: "<Surface sky focus><ExamExercise /></Surface>",
      inGroup: false,
    });
  });

  it("shows the passage, then each question with its choices; key 1 answers", async () => {
    const user = userEvent.setup();
    open();
    const passage = screen.getByRole("region", { name: X.passage });
    expect(passage).toHaveAttribute("lang", "fr");
    expect(passage).toHaveAttribute("tabindex", "0");
    expect(passage).toHaveTextContent("Lucie traverse le pont");
    const question = card(Q1.prompt);
    expect(within(question).getByText(CE_SESSION.exercises[0].title)).toBeInTheDocument();
    expect(choices().map((b) => b.textContent)).toEqual(Q1.options);
    expect(screen.getByRole("heading", { level: 1, name: en.examPrep.sections.CE.name })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.exercise.leave })).toHaveAttribute("href", "/exam-prep/CE?level=B1");

    await user.keyboard("1");
    expect(submitExamResponse).toHaveBeenCalledWith("41", 301, 0, Q1.options[0]);
    expect(await within(question).findByText(en.exercise.feedback.right)).toBeInTheDocument();
    await waitFor(() => expect(question).toHaveFocus());
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    for (const choice of choices()) expect(choice).toBeDisabled();
  });

  it("keeps the French signs with their word on screen, and sends the choice as written", async () => {
    const user = userEvent.setup();
    const option = "Il dit : « Oui ! »";
    seed({
      ...CE_SESSION,
      exercises: [
        {
          ...CE_SESSION.exercises[0],
          content: { text_fr: "Avis : fermé !", questions: [{ prompt: "Que dit-il ?", options: [option, "Non"] }] },
        },
      ],
    });
    submitExamResponse.mockResolvedValue(right(option));
    open();
    expect(screen.getByRole("region", { name: X.passage }).textContent).toBe("Avis\u00a0: fermé\u00a0!");
    expect(screen.getByRole("region", { name: "Que dit-il\u00a0?" })).toBeInTheDocument();
    expect(choices()[0].textContent).toBe("Il dit\u00a0: «\u00a0Oui\u00a0!\u00a0»");
    await user.keyboard("1");
    expect(submitExamResponse).toHaveBeenCalledWith("41", 301, 0, option);
    expect(await screen.findByText(en.exercise.feedback.right)).toBeInTheDocument();
  });

  it("one answer however fast the choices are pressed", async () => {
    const user = userEvent.setup();
    const pending = deferred();
    submitExamResponse.mockReturnValueOnce(pending.promise);
    open();
    await user.keyboard("12");
    await user.click(choices()[2]);
    act(() => {
      fireEvent.keyDown(window, { key: "3" });
      fireEvent.keyDown(window, { key: "4" });
    });
    expect(submitExamResponse).toHaveBeenCalledTimes(1);
    for (const choice of choices()) expect(choice).toHaveAttribute("aria-disabled", "true");
    await act(async () => pending.resolve(right(Q1.options[0])));
    expect(await screen.findByText(en.exercise.feedback.right)).toBeInTheDocument();
    expect(submitExamResponse).toHaveBeenCalledTimes(1);
  });

  it("a wrong answer is struck through with the right one and the why", async () => {
    const user = userEvent.setup();
    submitExamResponse.mockResolvedValueOnce({
      data: { is_correct: false, correct_answer: Q1.options[0], explanation: "Elle va au marché le samedi." },
    });
    open();
    await user.keyboard("2");
    const question = card(Q1.prompt);
    expect(await within(question).findByText(en.exercise.feedback.wrong)).toBeInTheDocument();
    expect(question.querySelector("del")).toHaveTextContent(Q1.options[1]);
    expect(question.querySelector("ins")).toHaveTextContent(Q1.options[0]);
    expect(within(question).getByText("Elle va au marché le samedi.")).toBeInTheDocument();
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
  });

  it("Enter continues once", async () => {
    const user = userEvent.setup();
    open();
    await user.keyboard("1");
    const question = card(Q1.prompt);
    await waitFor(() => expect(question).toHaveFocus());
    act(() => {
      fireEvent.keyDown(question, { key: "Enter" });
      fireEvent.keyDown(question, { key: "Enter" });
    });
    const second = await screen.findByRole("region", { name: shown(Q2.prompt) });
    expect(screen.queryByRole("button", { name: X.continue })).toBeNull();
    expect(choices().map((b) => b.textContent)).toEqual(Q2.options);
    await waitFor(() => expect(second).toHaveFocus());
    expect(screen.getByText("1 of 3")).toBeInTheDocument();
    expect(submitExamResponse).toHaveBeenCalledTimes(1);
  });

  it("Space and Enter in the passage scroll it and stay on the answer", async () => {
    const user = userEvent.setup();
    open();
    await user.keyboard("1");
    const question = card(Q1.prompt);
    await waitFor(() => expect(question).toHaveFocus());
    const passage = screen.getByRole("region", { name: X.passage });
    act(() => passage.focus());
    const space = fireEvent.keyDown(passage, { key: " " });
    const enter = fireEvent.keyDown(passage, { key: "Enter" });
    // Not taken: the browser scrolls the passage as it would.
    expect(space).toBe(true);
    expect(enter).toBe(true);
    expect(screen.getByRole("button", { name: X.continue })).toBeInTheDocument();
    expect(card(Q1.prompt)).toBeInTheDocument();
  });

  it("an answer that comes back after leaving changes nothing", async () => {
    const user = userEvent.setup();
    const pending = deferred();
    submitExamResponse.mockReturnValueOnce(pending.promise);
    open();
    await user.keyboard("1");
    await user.click(screen.getByRole("link", { name: en.exercise.leave }));
    expect(probe()).toBe("/exam-prep/CE?level=B1");
    await act(async () => pending.resolve(right(Q1.options[0])));
    expect(probe()).toBe("/exam-prep/CE?level=B1");
    expect(screen.queryByText(en.exercise.feedback.right)).toBeNull();
    expect(submitExamResponse).toHaveBeenCalledTimes(1);
    expect(completeExamSession).not.toHaveBeenCalled();
    expect(showToast).not.toHaveBeenCalled();
  });

  it("an answer that cannot be sent says so in the card and the choices work again", async () => {
    const user = userEvent.setup();
    submitExamResponse.mockRejectedValueOnce(new Error("offline"));
    open();
    await user.keyboard("1");
    const question = card(Q1.prompt);
    expect(await within(question).findByRole("alert")).toHaveTextContent(X.answerError);
    for (const choice of choices()) expect(choice).not.toHaveAttribute("aria-disabled");
    await user.keyboard("1");
    expect(await within(question).findByText(en.exercise.feedback.right)).toBeInTheDocument();
    expect(within(question).queryByRole("alert")).toBeNull();
    expect(submitExamResponse).toHaveBeenCalledTimes(2);
  });

  it("listening: Listen plays the passage and stops when leaving", async () => {
    const user = userEvent.setup();
    sessionStorage.clear();
    seed(CO_SESSION);
    const { unmount } = open("CO");
    const listen = screen.getByRole("button", { name: X.listen });
    await user.click(listen);
    expect(sounds).toHaveLength(1);
    expect(sounds[0].src).toBe("/media/exam/co-701.mp3");
    expect(sounds[0].play).toHaveBeenCalledTimes(1);
    expect(listen).toHaveAttribute("aria-disabled", "true");
    await user.click(listen);
    expect(sounds).toHaveLength(1);
    expect(generateTTS).not.toHaveBeenCalled();
    expect(screen.getByRole("link", { name: en.exercise.leave })).toHaveAttribute("href", "/exam-prep/CO?level=A2");
    unmount();
    expect(sounds[0].pause).toHaveBeenCalled();
  });

  it("listening: the passage stops once the session is being saved, and stays stopped at the end", async () => {
    const user = userEvent.setup();
    sessionStorage.clear();
    seed(CO_SESSION);
    const saved = deferred();
    completeExamSession.mockReturnValueOnce(saved.promise);
    open("CO");
    await user.click(screen.getByRole("button", { name: X.listen }));
    expect(sounds).toHaveLength(1);
    await user.keyboard("2");
    expect(sounds[0].pause).not.toHaveBeenCalled();
    await user.click(await screen.findByRole("button", { name: X.seeResults }));
    expect(await screen.findByText(X.finishing)).toBeInTheDocument();
    expect(sounds[0].pause).toHaveBeenCalled();
    await act(async () => saved.resolve({ data: { percentage: 100, cefr_estimate: "A2", xp_earned: 5 } }));
    expect(await screen.findByRole("region", { name: en.exercise.end.title })).toBeInTheDocument();
    expect(sounds).toHaveLength(1);
  });

  it("listening without an audio address speaks the passage, and a sound that cannot be made leaves the questions", async () => {
    const user = userEvent.setup();
    sessionStorage.clear();
    const session = structuredClone(CO_SESSION);
    delete session.exercises[0].content.audio_url;
    seed(session);
    const spoken = deferred();
    generateTTS.mockReturnValueOnce(spoken.promise);
    open("CO");
    await waitFor(() => expect(generateTTS).toHaveBeenCalledWith(session.exercises[0].content.passage_fr));
    const preparing = screen.getByRole("button", { name: X.preparing });
    expect(preparing).toHaveAttribute("aria-disabled", "true");
    await user.click(preparing);
    expect(sounds).toHaveLength(0);
    await act(async () => spoken.reject(new Error("offline")));
    expect(screen.getByText(X.noAudio)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: X.preparing })).toBeNull();
    await user.keyboard("2");
    expect(submitExamResponse).toHaveBeenCalledWith("41", 701, 0, "Du quai trois");
  });

  it("writing: the field takes focus, counts words, and Submit grades once", async () => {
    const user = userEvent.setup();
    sessionStorage.clear();
    seed(EE_SESSION);
    const sent = deferred();
    submitExamResponse.mockReturnValueOnce(sent.promise);
    open("EE");
    const field = screen.getByRole("textbox", { name: X.writeLabel });
    expect(field).toHaveFocus();
    expect(card(EE_SESSION.exercises[0].title)).toContainElement(field);
    // The card is named by a heading under the bar's h1, the exercise's French title.
    const title = within(card(EE_SESSION.exercises[0].title)).getByRole("heading", { level: 2, name: EE_SESSION.exercises[0].title });
    expect(title).toHaveAttribute("lang", "fr");
    expect(title).toHaveClass("text-small", "font-semibold");
    expect(screen.getByText(EE_SESSION.exercises[0].content.prompt_fr)).toHaveAttribute("lang", "fr");
    await user.type(field, "Je suis allé");
    expect(screen.getByText(fill(X.wordsLimit_other, { count: 3, limit: 120 }))).toBeInTheDocument();
    const submit = screen.getByRole("button", { name: X.submit });
    await user.click(submit);
    await user.click(submit);
    expect(submitExamResponse).toHaveBeenCalledTimes(1);
    expect(submitExamResponse).toHaveBeenCalledWith("41", 501, 0, "Je suis allé");
    expect(submit).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText(X.grading)).toBeInTheDocument();
    await act(async () => sent.resolve({ data: { response_id: 88, grading_status: "pending" } }));

    expect(await screen.findByText(fill(X.score, { score: 14, max: 20 }))).toBeInTheDocument();
    expect(pollExamGrading).toHaveBeenCalledTimes(1);
    expect(pollExamGrading.mock.calls[0][0]).toBe(88);
    expect(pollExamGrading.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
    const vocabulary = screen.getByText(X.criteria.vocabulary);
    const criteria = vocabulary.closest("dl");
    expect(vocabulary.tagName).toBe("DT");
    expect(vocabulary.nextElementSibling).toHaveTextContent(X.notScored);
    expect(criteria.textContent).not.toMatch(/[\u2013\u2014-]/);
    // Two columns on a phone, three from sm: five narrow columns in the
    // card broke "Orthographe" and "Vocabulary" inside the word.
    expect(criteria).toHaveClass("grid", "auto-rows-fr", "grid-cols-2", "sm:grid-cols-3");
    expect(criteria).not.toHaveClass("sm:grid-cols-5");
    const struck = screen.getByText("je suis allé").closest("del");
    expect(struck).toBeInTheDocument();
    expect(screen.getByText("je suis allée").closest("ins")).toBeInTheDocument();
    expect(screen.getByText("Accord.")).toBeInTheDocument();
    expect(screen.getByText("1 of 2")).toBeInTheDocument();
    await waitFor(() => expect(card(EE_SESSION.exercises[0].title)).toHaveFocus());

    await user.click(screen.getByRole("button", { name: X.nextExercise }));
    const next = await screen.findByRole("textbox", { name: X.writeLabel });
    expect(next).toHaveValue("");
    expect(next).toHaveFocus();
    expect(card(EE_SESSION.exercises[1].title)).toContainElement(next);
  });

  it("writing: grading that fails says so in the card, and the text stays to send again", async () => {
    const user = userEvent.setup();
    sessionStorage.clear();
    seed(EE_SESSION);
    submitExamResponse.mockResolvedValue({ data: { response_id: 88, grading_status: "pending" } });
    pollExamGrading.mockRejectedValueOnce(new ExamGradingPollError("timeout", "Grading timed out."));
    open("EE");
    const field = screen.getByRole("textbox", { name: X.writeLabel });
    await user.type(field, "Salut Malik");
    await user.click(screen.getByRole("button", { name: X.submit }));
    expect(await screen.findByRole("alert")).toHaveTextContent(X.gradeErrors.timeout);
    expect(field).toHaveValue("Salut Malik");
    expect(screen.getByRole("button", { name: X.submit })).not.toHaveAttribute("aria-disabled");
    await user.click(screen.getByRole("button", { name: X.submit }));
    expect(await screen.findByText(fill(X.score, { score: 14, max: 20 }))).toBeInTheDocument();
  });

  it("writing: a grade the server could not make says so, and Submit works again", async () => {
    const user = userEvent.setup();
    sessionStorage.clear();
    seed(EE_SESSION);
    submitExamResponse.mockResolvedValue({ data: { response_id: 88, grading_status: "pending" } });
    pollExamGrading.mockResolvedValueOnce({ status: "failed" });
    open("EE");
    const field = screen.getByRole("textbox", { name: X.writeLabel });
    await user.type(field, "Salut Malik");
    await user.click(screen.getByRole("button", { name: X.submit }));
    expect(await screen.findByRole("alert")).toHaveTextContent(X.gradeErrors.failed);
    expect(field).toHaveValue("Salut Malik");
    expect(screen.getByText("0 of 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: X.submit })).not.toHaveAttribute("aria-disabled");
  });

  it("leaving while grading stops the poll and changes nothing", async () => {
    const user = userEvent.setup();
    sessionStorage.clear();
    seed(EE_SESSION);
    const graded = deferred();
    submitExamResponse.mockResolvedValue({ data: { response_id: 88, grading_status: "pending" } });
    pollExamGrading.mockReturnValueOnce(graded.promise);
    open("EE");
    await user.type(screen.getByRole("textbox", { name: X.writeLabel }), "Salut Malik");
    await user.click(screen.getByRole("button", { name: X.submit }));
    await waitFor(() => expect(pollExamGrading).toHaveBeenCalledTimes(1));
    const { signal } = pollExamGrading.mock.calls[0][1];
    expect(signal.aborted).toBe(false);
    await user.click(screen.getByRole("link", { name: en.exercise.leave }));
    expect(probe()).toBe("/exam-prep/EE?level=B1");
    expect(signal.aborted).toBe(true);
    await act(async () => graded.resolve(structuredClone(DONE)));
    expect(screen.queryByText(fill(X.score, { score: 14, max: 20 }))).toBeNull();
    expect(probe()).toBe("/exam-prep/EE?level=B1");
    expect(showToast).not.toHaveBeenCalled();
    expect(completeExamSession).not.toHaveBeenCalled();
  });

  it("speaking: record, stop, then the transcript is graded; a refused microphone says so in the card", async () => {
    const user = userEvent.setup();
    sessionStorage.clear();
    seed(EO_SESSION);
    submitExamResponse.mockResolvedValue({ data: { response_id: 90, grading_status: "pending" } });
    voice.start.mockRejectedValueOnce(Object.assign(new Error("no"), { name: "NotAllowedError" }));
    open("EO");
    const exercise = card(EO_SESSION.exercises[0].title);
    expect(within(exercise).getByRole("heading", { level: 2, name: EO_SESSION.exercises[0].title })).toHaveAttribute("lang", "fr");
    expect(within(exercise).getByText(EO_SESSION.exercises[0].content.prompt_fr)).toHaveAttribute("lang", "fr");
    expect(within(exercise).getByText(fill(X.duration, { seconds: 60 }))).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: X.record }));
    expect(await within(exercise).findByRole("alert")).toHaveTextContent(X.micDenied);

    await user.click(screen.getByRole("button", { name: X.record }));
    expect(within(exercise).queryByRole("alert")).toBeNull();
    await user.click(await screen.findByRole("button", { name: X.stop }));
    expect(transcribeAudio).toHaveBeenCalledWith(expect.any(Blob), 601);
    expect(await screen.findByText(fill(X.score, { score: 14, max: 20 }))).toBeInTheDocument();
    expect(submitExamResponse).toHaveBeenCalledWith("41", 601, 0, "Mon quartier est calme.");
    expect(pollExamGrading).toHaveBeenCalledWith(90, { signal: expect.any(AbortSignal) });
    expect(screen.getByText(X.heard)).toBeInTheDocument();
    expect(screen.getByText("Mon quartier est calme.")).toHaveAttribute("lang", "fr");
    expect(screen.getByText("1 of 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: X.seeResults })).toBeInTheDocument();
  });

  it("a speaking grade that fails offers Retry with the same recording", async () => {
    const user = userEvent.setup();
    sessionStorage.clear();
    seed(EO_SESSION);
    const recording = new Blob(["only take"]);
    voice.stop.mockResolvedValueOnce(recording);
    submitExamResponse.mockResolvedValue({ data: { response_id: 90, grading_status: "pending" } });
    pollExamGrading.mockRejectedValueOnce(new ExamGradingPollError("server", "Grading service unavailable."));
    open("EO");
    await user.click(screen.getByRole("button", { name: X.record }));
    await user.click(await screen.findByRole("button", { name: X.stop }));
    expect(await screen.findByRole("alert")).toHaveTextContent(X.gradeErrors.server);
    // Retry is the exercise's own quiet action, as the others in the card.
    expect(screen.getByRole("button", { name: en.common.retry })).toHaveClass("glass", "text-accent");
    await user.click(screen.getByRole("button", { name: en.common.retry }));
    expect(await screen.findByText(fill(X.score, { score: 14, max: 20 }))).toBeInTheDocument();
    expect(transcribeAudio).toHaveBeenCalledTimes(2);
    expect(transcribeAudio.mock.calls[1][0]).toBe(recording);
    expect(voice.start).toHaveBeenCalledTimes(1);
  });

  it("ends with the score, the level and the XP; Again starts a new session at the same level", async () => {
    const user = userEvent.setup();
    open();
    await playThroughCE(user);
    const end = await screen.findByRole("region", { name: en.exercise.end.title });
    expect(within(end).getByText(fill(X.percent, { percent: 75 }))).toBeInTheDocument();
    expect(within(end).getByText(fill(X.level, { level: "B1" }))).toBeInTheDocument();
    expect(within(end).getByText(fill(X.xp, { count: 20 }))).toBeInTheDocument();
    expect(within(end).getByText(fill(X.questionsRight_other, { count: 2, total: 3 }))).toBeInTheDocument();
    expect(within(end).queryByText(fill(en.exercise.end.right_other, { count: 2, total: 3 }))).toBeNull();
    expect(showToast).toHaveBeenCalledWith(fill(X.xpToast, { count: 20 }), "success");
    expect(completeExamSession).toHaveBeenCalledWith("41");
    expect(within(end).getByRole("link", { name: X.backToSection })).toHaveAttribute("href", "/exam-prep/CE?level=B1");
    expect(within(end).getByRole("link", { name: X.backToHub })).toHaveAttribute("href", "/exam-prep");
    await waitFor(() => expect(end).toHaveFocus());

    await user.click(within(end).getByRole("button", { name: en.exercise.end.again }));
    const next = await screen.findByRole("region", { name: shown(NEXT_SESSION.exercises[0].content.questions[0].prompt) });
    expect(startExamSession).toHaveBeenCalledWith("CE", "B1", "practice");
    expect(getExamPracticeSession).not.toHaveBeenCalled();
    expect(probe()).toBe("/exam-prep/CE/42");
    expect(screen.getByText("0 of 1")).toBeInTheDocument();
    await waitFor(() => expect(next).toHaveFocus());
  });

  it("an Again that cannot start says so, and Retry tries again", async () => {
    const user = userEvent.setup();
    startExamSession.mockRejectedValueOnce(new Error("offline"));
    open();
    await playThroughCE(user);
    await user.click(await screen.findByRole("button", { name: en.exercise.end.again }));
    expect(await screen.findByRole("alert")).toHaveTextContent(X.againError);
    await user.click(screen.getByRole("button", { name: en.common.retry }));
    expect(await screen.findByRole("region", { name: shown(NEXT_SESSION.exercises[0].content.questions[0].prompt) })).toBeInTheDocument();
    expect(startExamSession).toHaveBeenCalledTimes(2);
  });

  it("a session that cannot be completed shows an error with Retry, which completes again", async () => {
    const user = userEvent.setup();
    completeExamSession.mockRejectedValueOnce(new Error("offline"));
    open();
    await playThroughCE(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(X.completeError);
    await user.click(screen.getByRole("button", { name: en.common.retry }));
    expect(await screen.findByRole("region", { name: en.exercise.end.title })).toBeInTheDocument();
    expect(completeExamSession).toHaveBeenCalledTimes(2);
  });

  it("a session that is nowhere says so and leads back to the section", async () => {
    sessionStorage.clear();
    open();
    expect(await screen.findByText(X.expired)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: X.backToSection })).toHaveAttribute("href", "/exam-prep/CE");
    expect(screen.getByRole("link", { name: en.exercise.leave })).toHaveAttribute("href", "/exam-prep/CE");
    expect(submitExamResponse).not.toHaveBeenCalled();
    expect(generateTTS).not.toHaveBeenCalled();
    expect(completeExamSession).not.toHaveBeenCalled();
  });

  it("speaks French with tu, with the same keys", async () => {
    expect(keyPaths(fr.examPrep)).toEqual(keyPaths(en.examPrep));
    await i18n.changeLanguage("fr");
    sessionStorage.clear();
    seed(EE_SESSION);
    open("EE");
    const field = screen.getByRole("textbox", { name: fr.examPrep.exercise.writeLabel });
    const placeholder = field.getAttribute("placeholder");
    expect(placeholder).toBe(fr.examPrep.exercise.writePlaceholder);
    expect(placeholder).not.toMatch(/\bvous\b|\bvotre\b|Écrivez/i);
    expect(screen.getByRole("button", { name: fr.examPrep.exercise.submit })).toBeInTheDocument();
  });

  describe("in training", () => {
    const TIP = { fr: "Cherche les noms de lieux.", en: "Look for place names." };
    const asTraining = (session) => ({
      ...session,
      kind: "training",
      exercises: session.exercises.map((ex) => ({
        ...ex,
        content: { ...ex.content, questions: ex.content.questions.map((q) => ({ ...q, tip: TIP })) },
      })),
    });

    it("shows a tip with each question, in the interface's language", async () => {
      seed(asTraining(CE_SESSION));
      open();
      expect(within(card(Q1.prompt)).getByText(/Look for place names/)).toBeInTheDocument();
      await act(() => i18n.changeLanguage("fr"));
      expect(within(card(Q1.prompt)).getByText(/Cherche les noms de lieux/)).toBeInTheDocument();
    });

    it("practice shows no tip, whatever the session holds", () => {
      seed({ ...asTraining(CE_SESSION), kind: undefined });
      open();
      expect(screen.queryByText(/Look for place names/)).toBeNull();
    });

    it("the recording may be played again", async () => {
      sessionStorage.clear();
      seed(asTraining(CO_SESSION));
      open("CO");
      await userEvent.click(screen.getByRole("button", { name: X.listen }));
      act(() => sounds[0].onended());
      await userEvent.click(screen.getByRole("button", { name: "Listen again" }));
      expect(sounds).toHaveLength(2);
      expect(sounds[1].play).toHaveBeenCalledTimes(1);
    });

    it("ends without a level and says why; Again and the way back stay in training", async () => {
      const user = userEvent.setup();
      seed(asTraining(CE_SESSION));
      completeExamSession.mockResolvedValue({ data: { percentage: 67, cefr_estimate: "", xp_earned: 15 } });
      startExamTraining.mockResolvedValue({ data: asTraining(NEXT_SESSION) });
      open();
      await playThroughCE(user);
      const end = await screen.findByRole("region", { name: en.exercise.end.title });
      expect(within(end).getByText(en.examTraining.notCounted)).toBeInTheDocument();
      expect(within(end).queryByText(/Estimated level/)).toBeNull();
      expect(within(end).getByRole("link", { name: X.backToSection })).toHaveAttribute(
        "href",
        "/exam-prep/CE/training?level=B1",
      );
      await user.click(within(end).getByRole("button", { name: en.exercise.end.again }));
      await screen.findByRole("region", { name: shown(NEXT_SESSION.exercises[0].content.questions[0].prompt) });
      expect(startExamTraining).toHaveBeenCalledWith("CE", { level: "B1" });
      expect(startExamSession).not.toHaveBeenCalled();
    });
  });

  describe("opened again, with nothing in this tab", () => {
    // As GET sessions/<id>/ sends it: each question with its answer, or null.
    const reopened = (session, answers, extra) => ({
      data: {
        ...session,
        completed: false,
        kind: "practice",
        position: answers.includes(null) ? answers.indexOf(null) : null,
        exercises: session.exercises.map((ex, e) => {
          if (!ex.content.questions) return { ...ex, answer: answers[e] };
          const before = session.exercises.slice(0, e).reduce((n, x) => n + x.content.questions.length, 0);
          const questions = ex.content.questions.map((q, i) => ({ ...q, answer: answers[before + i] }));
          return { ...ex, content: { ...ex.content, questions } };
        }),
        ...extra,
      },
    });
    const answer = (option, correct = true) => ({
      answer: option,
      is_correct: correct,
      correct_answer: option,
      explanation: "",
    });
    const finished = (extra) => ({
      data: {
        completed: true,
        session_id: 41,
        section: "CE",
        cefr_level: "B1",
        mode: "practice",
        kind: "practice",
        result: { score: 2, max_score: 3, percentage: 66.7, cefr_estimate: "B1" },
        ...extra,
      },
    });

    const text = (grading_status, extra) => ({
      answer: "Salut Malik",
      response_id: 77,
      grading_status,
      grading: null,
      ...extra,
    });

    beforeEach(() => sessionStorage.clear());

    it("says it is loading, then goes on at the first question without an answer", async () => {
      const user = userEvent.setup();
      getExamPracticeSession.mockResolvedValue(
        reopened(CE_SESSION, [answer(Q1.options[0]), answer(Q2.options[1], false), null]),
      );
      open();
      expect(screen.getByRole("status")).toHaveTextContent(X.loading);
      expect(await screen.findByRole("region", { name: shown(Q3.prompt) })).toBeInTheDocument();
      expect(getExamPracticeSession).toHaveBeenCalledWith("41");
      expect(screen.getByText("2 of 3")).toBeInTheDocument();
      submitExamResponse.mockResolvedValue(right(Q3.options[0]));
      await user.keyboard("1");
      await user.click(await screen.findByRole("button", { name: X.seeResults }));
      const end = await screen.findByRole("region", { name: en.exercise.end.title });
      // One right before, one right now.
      expect(within(end).getByText(fill(X.questionsRight_other, { count: 2, total: 3 }))).toBeInTheDocument();
    });

    it("listening plays the recording and never asks for the passage's voice", async () => {
      const [exercise] = CO_SESSION.exercises;
      const { passage_fr: _, ...content } = exercise.content;
      getExamPracticeSession.mockResolvedValue(
        reopened({ ...CO_SESSION, exercises: [{ ...exercise, content }] }, [null]),
      );
      open("CO");
      await userEvent.click(await screen.findByRole("button", { name: X.listen }));
      expect(sounds).toHaveLength(1);
      expect(generateTTS).not.toHaveBeenCalled();
    });

    it("a finished session shows its result, and nothing to answer", async () => {
      getExamPracticeSession.mockResolvedValue(finished());
      open();
      const end = await screen.findByRole("region", { name: en.exercise.end.title });
      expect(within(end).getByText(fill(X.percent, { percent: 67 }))).toBeInTheDocument();
      expect(within(end).getByText(fill(X.questionsRight_other, { count: 2, total: 3 }))).toBeInTheDocument();
      expect(within(end).getByRole("link", { name: X.backToSection })).toHaveAttribute("href", "/exam-prep/CE?level=B1");
      expect(screen.queryByRole("group", { name: X.choices })).toBeNull();
      expect(completeExamSession).not.toHaveBeenCalled();
      expect(showToast).not.toHaveBeenCalled();
    });

    it("a finished training says it does not count", async () => {
      getExamPracticeSession.mockResolvedValue(finished({ kind: "training" }));
      open();
      expect(await screen.findByText(en.examTraining.notCounted)).toBeInTheDocument();
    });

    it("with everything answered, only the end is left, and it is asked for", async () => {
      const user = userEvent.setup();
      const all = [Q1, Q2, Q3].map((q) => answer(q.options[0]));
      getExamPracticeSession.mockResolvedValue(reopened(CE_SESSION, all));
      open();
      expect(await screen.findByText(X.allAnswered)).toBeInTheDocument();
      expect(completeExamSession).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: X.seeResults }));
      expect(await screen.findByRole("region", { name: en.exercise.end.title })).toBeInTheDocument();
    });

    it("a load that fails offers Retry, and focus stays on the card", async () => {
      const user = userEvent.setup();
      getExamPracticeSession
        .mockRejectedValueOnce(new Error("offline"))
        .mockResolvedValue(reopened(CE_SESSION, [null, null, null]));
      open();
      expect(await screen.findByRole("alert")).toHaveTextContent(X.loadError);
      await user.click(screen.getByRole("button", { name: en.common.retry }));
      expect(await screen.findByRole("region", { name: shown(Q1.prompt) })).toHaveFocus();
    });

    it("a session the server can no longer show offers a new start of its kind", async () => {
      const user = userEvent.setup();
      getExamPracticeSession.mockRejectedValue(
        refused(410, { code: "not_resumable", section: "CE", cefr_level: "B1", mode: "practice", kind: "training" }),
      );
      startExamTraining.mockResolvedValue({ data: NEXT_SESSION });
      open();
      expect(await screen.findByText(X.old)).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: X.startNew }));
      expect(startExamTraining).toHaveBeenCalledWith("CE", { level: "B1" });
      await waitFor(() => expect(probe()).toBe("/exam-prep/CE/42"));
    });

    it("a session of another section, or of exam mode, is not shown", async () => {
      getExamPracticeSession.mockResolvedValue(reopened(CO_SESSION, [null]));
      const { unmount } = open("CE");
      expect(await screen.findByText(X.expired)).toBeInTheDocument();
      unmount();
      getExamPracticeSession.mockRejectedValue(refused(400, { code: "not_practice" }));
      open("CE");
      expect(await screen.findByText(X.expired)).toBeInTheDocument();
    });

    it("a session finished in another tab shows its result, when answering and when ending", async () => {
      const user = userEvent.setup();
      seed(CE_SESSION);
      submitExamResponse.mockRejectedValue(refused(400, { code: "session_over" }));
      getExamPracticeSession.mockResolvedValue(finished());
      const { unmount } = open();
      await user.keyboard("1");
      expect(await screen.findByRole("region", { name: en.exercise.end.title })).toHaveFocus();
      unmount();

      submitExamResponse.mockReset();
      seed(CE_SESSION);
      completeExamSession.mockRejectedValue(refused(400, { code: "session_over" }));
      open();
      await playThroughCE(user);
      expect(await screen.findByRole("region", { name: en.exercise.end.title })).toBeInTheDocument();
      expect(getExamPracticeSession).toHaveBeenCalledTimes(2);
    });

    it.each([
      ["CE", CE_SESSION, [answer(Q1.options[0]), null, null], Q2.prompt],
      ["CO", { ...CO_SESSION, exercises: [CO_SESSION.exercises[0], { ...CO_SESSION.exercises[0], id: 702, title: "Au quai", content: { ...CO_SESSION.exercises[0].content, questions: [Q2] } }] }, [answer("Du quai un"), null], Q2.prompt],
      ["EE", EE_SESSION, [text("done", { grading: DONE.grading }), null], "Une lettre au voisin"],
      ["EO", { ...EO_SESSION, exercises: [...EO_SESSION.exercises, { ...EO_SESSION.exercises[0], id: 602, title: "Ta ville" }] }, [text("done", { grading: DONE.grading }), null], "Ta ville"],
    ])("%s: started here, it shows without a request; a reload after an answer goes on after it", async (section, session, answers, next) => {
      const user = userEvent.setup();
      seed(session);
      submitExamResponse.mockResolvedValue(
        ["CE", "CO"].includes(section) ? right("Du quai un") : { data: { response_id: 88, grading_status: "pending" } },
      );
      const { unmount } = open(section);
      if (section === "EE") {
        await user.type(screen.getByRole("textbox"), "Salut Malik");
        await user.click(screen.getByRole("button", { name: X.submit }));
      } else if (section === "EO") {
        await user.click(screen.getByRole("button", { name: X.record }));
        await user.click(await screen.findByRole("button", { name: X.stop }));
      } else {
        await user.keyboard("1");
      }
      await screen.findByRole("button", { name: section === "CE" ? X.continue : X.nextExercise });
      expect(getExamPracticeSession).not.toHaveBeenCalled();
      unmount();

      getExamPracticeSession.mockResolvedValue(reopened(session, answers));
      open(section);
      expect(await screen.findByRole("region", { name: shown(next) })).toBeInTheDocument();
      expect(getExamPracticeSession).toHaveBeenCalledTimes(1);
    });

    it("once finished here, a reload shows the result too", async () => {
      const user = userEvent.setup();
      seed(CE_SESSION);
      const { unmount } = open();
      await playThroughCE(user);
      await screen.findByRole("region", { name: en.exercise.end.title });
      unmount();
      getExamPracticeSession.mockResolvedValue(finished());
      open();
      expect(await screen.findByRole("region", { name: en.exercise.end.title })).toBeInTheDocument();
      expect(completeExamSession).toHaveBeenCalledTimes(1);
    });

    it("a question answered in another tab shows the first answer's verdict, and says so", async () => {
      const user = userEvent.setup();
      seed(CE_SESSION);
      submitExamResponse.mockResolvedValue({
        data: { is_correct: false, answer: Q1.options[2], already_answered: true, correct_answer: Q1.options[0], explanation: "" },
      });
      open();
      await user.keyboard("1");
      const question = card(Q1.prompt);
      expect(await within(question).findByText(en.exercise.feedback.repeat)).toBeInTheDocument();
      expect(within(question).getByText(en.exercise.feedback.wrong)).toBeInTheDocument();
      expect(question.querySelector("del")).toHaveTextContent(Q1.options[2]);
      expect(screen.getByText("1 of 3")).toBeInTheDocument();
    });

    it("goes over a question that has its answer already", async () => {
      const user = userEvent.setup();
      getExamPracticeSession.mockResolvedValue(reopened(CE_SESSION, [null, answer(Q2.options[1]), null]));
      open();
      await screen.findByRole("region", { name: shown(Q1.prompt) });
      await user.keyboard("1");
      await user.click(await screen.findByRole("button", { name: X.nextExercise }));
      expect(await screen.findByRole("region", { name: shown(Q3.prompt) })).toBeInTheDocument();
      expect(screen.getByText("2 of 3")).toBeInTheDocument();
    });

    it("a question removed since is in neither count at the end", async () => {
      const user = userEvent.setup();
      seed(CE_SESSION);
      completeExamSession.mockResolvedValue({ data: { score: 2, max_score: 2, percentage: 100, cefr_estimate: "B1" } });
      open();
      await playThroughCE(user);
      const end = await screen.findByRole("region", { name: en.exercise.end.title });
      expect(within(end).getByText(fill(X.questionsRight_other, { count: 2, total: 2 }))).toBeInTheDocument();
      expect(screen.getByText("2 of 2")).toBeInTheDocument();
    });

    it("with no question left at the end, it offers a new session", async () => {
      const user = userEvent.setup();
      const gone = refused(410, { code: "not_resumable", section: "CE", cefr_level: "B1", mode: "practice", kind: "practice" });
      seed(CE_SESSION);
      completeExamSession.mockRejectedValue(gone);
      getExamPracticeSession.mockRejectedValue(gone);
      open();
      await playThroughCE(user);
      expect(await screen.findByText(X.old)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: X.startNew })).toBeInTheDocument();
    });

    // A step's own way to send a text: typed, or said.
    async function sendText(user, section) {
      if (section === "EE") {
        await user.type(await screen.findByRole("textbox"), "Salut Malik");
        await user.click(screen.getByRole("button", { name: X.submit }));
      } else {
        await user.click(await screen.findByRole("button", { name: X.record }));
        await user.click(await screen.findByRole("button", { name: X.stop }));
      }
    }

    it.each([["EE", EE_SESSION], ["EO", EO_SESSION]])(
      "%s: a session finished in another tab shows its result",
      async (section, session) => {
        const user = userEvent.setup();
        seed(session);
        submitExamResponse.mockRejectedValue(refused(400, { code: "session_over" }));
        getExamPracticeSession.mockResolvedValue(finished({ section }));
        open(section);
        await sendText(user, section);
        expect(await screen.findByRole("region", { name: en.exercise.end.title })).toHaveFocus();
        expect(screen.queryByRole("alert")).toBeNull();
      },
    );

    it.each([["EE", 404], ["EE", 400], ["EO", 404], ["EO", 400]])(
      "%s: a text whose exercise was removed (%s) stays in sight until Continue",
      async (section, status) => {
        const user = userEvent.setup();
        const [first] = (section === "EE" ? EE_SESSION : EO_SESSION).exercises;
        const session = {
          ...(section === "EE" ? EE_SESSION : EO_SESSION),
          exercises: [first, { ...first, id: 999, title: "Le suivant" }],
        };
        seed(session);
        submitExamResponse.mockRejectedValue(refused(status, { detail: "Exercise not found." }));
        getExamPracticeSession.mockResolvedValue(
          reopened({ ...session, exercises: session.exercises.slice(1) }, [null]),
        );
        open(section);
        await sendText(user, section);
        const message = await screen.findByText(X.removed);
        // Focus reads it out: no live region says it a second time.
        expect(message).toHaveFocus();
        expect(message.closest("[role=alert], [role=status], [aria-live]")).toBeNull();
        expect(screen.queryByRole("alert")).toBeNull();
        const kept = section === "EE" ? "Salut Malik" : "Mon quartier est calme.";
        const field = screen.getByRole("textbox", { name: section === "EE" ? X.writeLabel : X.heard });
        expect(field).toHaveValue(kept);
        expect(field).toHaveAttribute("readonly");
        expect(getExamPracticeSession).not.toHaveBeenCalled();
        expect(screen.queryByRole("button", { name: X.record })).toBeNull();

        await user.click(screen.getByRole("button", { name: en.examTraining.versions.copy }));
        expect(await navigator.clipboard.readText()).toBe(kept);
        expect(screen.getByText(en.examTraining.versions.copied)).toBeInTheDocument();

        screen.getByRole("button", { name: X.continue }).focus();
        await user.keyboard("{Enter}");
        expect(await screen.findByRole("region", { name: "Le suivant" })).toBeInTheDocument();
        expect(screen.getByText("0 of 1")).toBeInTheDocument();
      },
    );

    it("a text whose exercise was removed says so in French with tu", async () => {
      const user = userEvent.setup();
      await i18n.changeLanguage("fr");
      seed(EE_SESSION);
      submitExamResponse.mockRejectedValue(refused(404, { detail: "Exercise not found." }));
      open("EE");
      await user.type(screen.getByRole("textbox"), "Salut Malik");
      await user.click(screen.getByRole("button", { name: fr.examPrep.exercise.submit }));
      expect(
        await screen.findByText("Cet exercice n'est plus disponible. Ton texte est encore là : copie-le si tu veux le garder."),
      ).toHaveFocus();
    });

    it.each([400, 404])("speaking: a recording that cannot be transcribed (%s) stays, to send again", async (status) => {
      const user = userEvent.setup();
      seed(EO_SESSION);
      const recording = new Blob(["only take"]);
      voice.stop.mockResolvedValueOnce(recording);
      transcribeAudio.mockRejectedValueOnce(refused(status, { audio: ["Unreadable."] }));
      open("EO");
      await sendText(user, "EO");
      expect(await screen.findByRole("alert")).toHaveTextContent(X.transcribeError);
      expect(getExamPracticeSession).not.toHaveBeenCalled();
      submitExamResponse.mockResolvedValue({ data: { response_id: 90, grading_status: "pending" } });
      await user.click(screen.getByRole("button", { name: en.common.retry }));
      expect(await screen.findByText(DONE.grading.feedback_en)).toBeInTheDocument();
      expect(transcribeAudio.mock.calls[1][0]).toBe(recording);
    });

    it("sends the number a question had at the start, and counts the ones shown", async () => {
      const user = userEvent.setup();
      // Question 2 of the exercise was removed since.
      const session = structuredClone(CE_SESSION);
      session.exercises = [session.exercises[0]];
      session.exercises[0].content.questions = [{ ...Q1, index: 0 }, { ...Q2, index: 2 }];
      getExamPracticeSession.mockResolvedValue(reopened(session, [answer(Q1.options[0]), null]));
      open();
      const question = await screen.findByRole("region", { name: shown(Q2.prompt) });
      expect(within(question).getByText(/Question 2 of 2/)).toBeInTheDocument();
      await user.keyboard("1");
      expect(submitExamResponse).toHaveBeenCalledWith("41", CE_SESSION.exercises[0].id, 2, Q2.options[0]);
    });

    it("writing: a text the server cannot read stays in the field", async () => {
      const user = userEvent.setup();
      seed(EE_SESSION);
      submitExamResponse.mockRejectedValue(refused(400, { answer: ["Null characters are not allowed."] }));
      open("EE");
      await sendText(user, "EE");
      expect(await screen.findByRole("alert")).toHaveTextContent(X.gradeErrors.failed);
      expect(screen.getByRole("textbox")).toHaveValue("Salut Malik");
      expect(getExamPracticeSession).not.toHaveBeenCalled();
    });

    it("writing: a text being marked is awaited, not sent again", async () => {
      const poll = deferred();
      pollExamGrading.mockReturnValue(poll.promise);
      getExamPracticeSession.mockResolvedValue(reopened(EE_SESSION, [text("pending"), null], { position: 0 }));
      open("EE");
      const field = await screen.findByRole("textbox");
      expect(field).toHaveValue("Salut Malik");
      expect(field).toHaveAttribute("readonly");
      expect(screen.getByText(X.grading)).toBeInTheDocument();
      expect(pollExamGrading.mock.calls[0][0]).toBe(77);
      await act(async () => poll.resolve(structuredClone(DONE)));
      expect(await screen.findByText(DONE.grading.feedback_en)).toBeInTheDocument();
      expect(submitExamResponse).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole("button", { name: X.nextExercise }));
      expect(screen.getByRole("textbox")).toHaveValue("");
    });

    it("writing: a text whose marking failed is there to send again", async () => {
      const user = userEvent.setup();
      submitExamResponse.mockResolvedValue({ data: { response_id: 77 } });
      const done = text("done", { grading: DONE.grading });
      getExamPracticeSession.mockResolvedValue(reopened(EE_SESSION, [done, text("failed")], { position: 1 }));
      open("EE");
      expect(await screen.findByRole("alert")).toHaveTextContent(X.gradeErrors.failed);
      expect(screen.getByText("1 of 2")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: X.submit }));
      expect(submitExamResponse).toHaveBeenCalledWith("41", 502, 0, "Salut Malik");
      expect(await screen.findByRole("button", { name: X.seeResults })).toBeInTheDocument();
    });

    it("speaking: the transcript is marked on, or sent again when its marking failed", async () => {
      const user = userEvent.setup();
      getExamPracticeSession.mockResolvedValue(reopened(EO_SESSION, [text("pending")], { position: 0 }));
      const { unmount } = open("EO");
      expect(await screen.findByText(DONE.grading.feedback_en)).toBeInTheDocument();
      expect(submitExamResponse).not.toHaveBeenCalled();
      unmount();

      submitExamResponse.mockResolvedValue({ data: { response_id: 77 } });
      getExamPracticeSession.mockResolvedValue(reopened(EO_SESSION, [text("failed")], { position: 0 }));
      open("EO");
      await user.click(await screen.findByRole("button", { name: en.common.retry }));
      expect(await screen.findByText(DONE.grading.feedback_en)).toBeInTheDocument();
      expect(submitExamResponse).toHaveBeenCalledWith("41", 601, 0, "Salut Malik");
      expect(transcribeAudio).not.toHaveBeenCalled();
    });
  });
});
