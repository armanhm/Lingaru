import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import i18n from "../../i18n";

// The kit build swaps the app's API client for the fake one (vite.kit.config.mjs);
// the tests do the same, so every screen here runs on the fixtures.
vi.mock("../../api/client", async () => import("../fakeClient"));

import client, { setApiMode, setLearner } from "../fakeClient";
import { THEMES } from "../../design/themes";
import KitBoard from "../KitBoard";
import FrameApp from "../FrameApp";
import { DEFAULT_STATE, PATTERN_SCREENS, PLACE_SCREENS, SCREENS, STATE_MESSAGE, readFrameParams } from "../kitState";
import { READ_SCREENS } from "../places/read";
import { TODAY_FR } from "../fixtures/core";
import { setKitPreferences } from "../fixtures/users";
import { PRACTICE_SCREENS } from "../places/practice";
import { PRACTICE2_SCREENS } from "../places/practice2";
import { EXAM_MODE_SCREENS } from "../places/examMode";
import { FLASHCARD_SCREENS } from "../places/flashcards";

const frontend = join(import.meta.dirname, "../../..");

beforeEach(async () => {
  localStorage.clear();
  setLearner("fr");
  await i18n.changeLanguage("en");
});

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.className = "";
});

describe("the UI kit", () => {
  it("the board renders tokens, components and screens", () => {
    const { container } = render(<KitBoard />);
    expect(container.querySelector("[data-ui-kit]")).not.toBeNull();
    for (const name of ["Tokens", "Components", "Pattern pieces", "Screens"]) {
      expect(screen.getByRole("heading", { level: 2, name })).toBeInTheDocument();
    }
    expect(SCREENS.map((s) => s.route)).toEqual([
      "/today",
      "/today",
      "/practice",
      "/read",
      "/ask",
      "/you",
      "/settings",
      "/progress",
    ]);
    expect(SCREENS.filter((s) => s.route === "/today").map((s) => s.learner)).toEqual(["fr", "en"]);
    for (const s of SCREENS) {
      const frames = container.querySelectorAll(`iframe[data-screen="${s.id}"]`);
      expect([...frames].map((f) => f.getAttribute("width")), s.id).toEqual(["390", "1280"]);
      for (const f of frames) {
        const src = new URL(f.getAttribute("src"), "http://kit.test/kit.html");
        expect(src.searchParams.get("frame")).toBe(s.route);
        expect(src.searchParams.get("learner")).toBe(s.learner);
      }
    }
  });

  it("the board has a frame for each of the five pilots", () => {
    const { container } = render(<KitBoard />);
    expect(screen.getByRole("heading", { level: 3, name: "Page patterns" })).toBeInTheDocument();
    expect(PATTERN_SCREENS.map((s) => s.route)).toEqual([
      "/practice/srs",
      "/news/7",
      "/grammar",
      "/assistant",
      "/settings/profile",
    ]);
    for (const s of PATTERN_SCREENS) {
      const frames = container.querySelectorAll(`iframe[data-screen="${s.id}"]`);
      expect([...frames].map((f) => f.getAttribute("width")), s.id).toEqual(["390", "1280"]);
      const src = new URL(frames[0].getAttribute("src"), "http://kit.test/kit.html");
      expect(src.searchParams.get("frame")).toBe(s.route);
    }
  });

  // The place projects' pages, after the pilots: each project's frames come
  // from its own file in kit/places, joined in kitState.
  it("the board has a Places group with each place's frames", () => {
    const { container } = render(<KitBoard />);
    const group = screen.getByRole("group", { name: "Places" });
    expect(PLACE_SCREENS.map((s) => s.route)).toContain("/practice/conjugation?verb=parler");
    expect(new Set(PLACE_SCREENS.map((s) => s.id)).size).toBe(PLACE_SCREENS.length);
    for (const s of PLACE_SCREENS) {
      const frames = group.querySelectorAll(`iframe[data-screen="${s.id}"]`);
      expect([...frames].map((f) => f.getAttribute("width")), s.id).toEqual(["390", "1280"]);
      const src = new URL(frames[0].getAttribute("src"), "http://kit.test/kit.html");
      expect(src.searchParams.get("frame")).toBe(s.route);
      expect(container.querySelectorAll(`iframe[data-screen="${s.id}"]`)).toHaveLength(2);
    }
  });

  it("the Places group has its intro", () => {
    render(<KitBoard />);
    const group = screen.getByRole("group", { name: "Places" });
    expect(within(group).getByText(i18n.t("kit.sections.placesIntro"))).toBeInTheDocument();
  });

  // A frame's name is its kit.screens key; a missing key would show the raw id.
  it.each(PRACTICE_SCREENS.map((s) => [s.id]))("the Practice frame %s has a name in both locales", (id) => {
    for (const lng of ["en", "fr"]) {
      expect(i18n.exists(`kit.screens.${id}`, { lng }), `${lng} ${id}`).toBe(true);
    }
  });

  it.each(PRACTICE2_SCREENS.map((s) => [s.id]))("the Practice 2 frame %s has a name in both locales", (id) => {
    for (const lng of ["en", "fr"]) {
      expect(i18n.exists(`kit.screens.${id}`, { lng }), `${lng} ${id}`).toBe(true);
    }
  });

  it.each(EXAM_MODE_SCREENS.map((s) => [s.id]))("the exam mode frame %s has a name in both locales", (id) => {
    for (const lng of ["en", "fr"]) {
      expect(i18n.exists(`kit.screens.${id}`, { lng }), `${lng} ${id}`).toBe(true);
    }
  });

  // Each scene plays itself to its moment.
  it.each([
    ["day", "12 to review, 5 new"],
    ["new", "5 new words"],
    ["last", "1 to review"],
    ["done", "That makes 17 cards today."],
    ["waiting", "The others are spread over the next days."],
    ["nothing", "No cards today"],
    ["offline", /^2 answers are not sent yet/],
  ])("the flashcards frame %s has its name and reaches its moment", async (scene, text) => {
    const frame = FLASHCARD_SCREENS.find((s) => s.id === `flashcards-${scene}`);
    expect(PLACE_SCREENS).toContain(frame);
    for (const lng of ["en", "fr"]) expect(i18n.exists(`kit.screens.${frame.id}`, { lng }), lng).toBe(true);
    window.history.replaceState({}, "", `?${new URLSearchParams({ frame: frame.route })}`);
    try {
      render(<FrameApp route={frame.route} initial={DEFAULT_STATE} />);
      expect(await screen.findByText(text, {}, { timeout: 9000 })).toBeInTheDocument();
      const undo = screen.queryByRole("button", { name: "Undo" });
      if (["last", "done", "waiting", "offline"].includes(scene)) expect(undo).toBeInTheDocument();
      else expect(undo).toBeNull();
    } finally {
      window.history.replaceState({}, "", "/");
    }
  }, 15000);

  it("PLACE_SCREENS holds the exam mode frames, ids unique", () => {
    expect(PLACE_SCREENS).toEqual(expect.arrayContaining(EXAM_MODE_SCREENS));
    expect(EXAM_MODE_SCREENS.map((s) => s.id)).toEqual([
      "exam-mode-start",
      "exam-mode-ce",
      "exam-mode-co",
      "exam-mode-paused",
      "exam-mode-review",
      "exam-mode-ee-start",
      "exam-mode-ee",
      "exam-mode-ee-review",
      "training-ee-start",
      "training-ee",
    ]);
    const ids = PLACE_SCREENS.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each([["CE", 2], ["EO", 2], ["EE", 1]])("the %s exercises say which the next session takes: %i", async (section, taken) => {
    const { data } = await client.get("/exam-prep/exercises/", { params: { section, level: "B1" } });
    expect(data).toHaveLength(3);
    expect(data.filter((ex) => ex.in_next_session)).toHaveLength(taken);
  });

  it("the training fixtures answer start, resume, the help and the marking", async () => {
    const reading = await client.post("/exam-prep/sessions/start/", { section: "CE", kind: "training", cefr_level: "B1" });
    expect(reading.data).toMatchObject({ session_id: 98, kind: "training" });
    expect(reading.data.exercises[0].content.questions[0].tip.fr).toBeTruthy();
    const writing = await client.get("/exam-prep/sessions/97/resume/");
    expect(writing.data.exercises[0].help.tips).toHaveLength(2);
    const nudge = await client.post("/exam-prep/training/unblock/", { exercise_id: 503, text: "" });
    expect(nudge.data.ideas).toHaveLength(2);
    const marked = await client.post("/exam-prep/sessions/97/complete/");
    expect(marked.data).toMatchObject({ kind: "training", status: "done", cefr_estimate: "" });
    const last = await client.get("/exam-prep/sessions/99/resume/");
    expect(last.data).toMatchObject({ completed: true, result: { kind: "training" } });
  });

  it("the exam mode fixtures answer start by kind, and resume, respond and complete by session", async () => {
    // A practice start still gets Practice 2's session.
    const practice = await client.post("/exam-prep/sessions/start/", { section: "CE", cefr_level: "B1", mode: "practice" });
    expect(practice.data.session_id).toBe(41);
    const ce = await client.post("/exam-prep/sessions/start/", { section: "CE", cefr_level: "A1", kind: "exam_short" });
    expect(ce.data).toMatchObject({ session_id: 91, section: "CE" });
    const co = await client.post("/exam-prep/sessions/start/", { section: "CO", cefr_level: "A1", kind: "exam_short" });
    expect(co.data).toMatchObject({ session_id: 92, section: "CO" });

    const resumed = await client.get("/exam-prep/sessions/91/resume/");
    expect(resumed.data).toMatchObject({ position: 1, kind: "exam_short" });
    expect(Date.parse(resumed.data.deadline_at)).toBeGreaterThan(Date.now());
    expect(JSON.stringify(resumed.data)).not.toMatch(/correct_answer|explanation/);
    const listening = await client.get("/exam-prep/sessions/92/resume/");
    expect(listening.data.exercises.map((e) => e.id)).toEqual([401, 402]);
    expect(listening.data.drawn).toHaveLength(5);

    const first = await client.post("/exam-prep/sessions/91/respond/", { exercise_id: 301, question_index: 1, answer: "x" });
    expect(first.data).toEqual({ position: 2 });
    const second = await client.post("/exam-prep/sessions/92/respond/", { exercise_id: 402, question_index: 0, answer: "x" });
    expect(second.data).toEqual({ position: 4 });

    const done = await client.get("/exam-prep/sessions/93/resume/");
    expect(done.data).toMatchObject({ completed: true, result: { score: 2, max_score: 4 } });
    expect(done.data.result.review).toHaveLength(4);
    const complete = await client.post("/exam-prep/sessions/91/complete/");
    expect(complete.data).toMatchObject({ max_score: 4, xp_earned: 0 });
    const writing = await client.post("/exam-prep/sessions/start/", { section: "EE", cefr_level: "A1", kind: "exam_full" });
    expect(writing.data).toMatchObject({ session_id: 95, section: "EE" });
    const draft = await client.post("/exam-prep/sessions/95/draft/", { exercise_id: 503, text: "x", seq: 4 });
    expect(draft.data).toEqual({ saved_seq: 4, stored: true });
    const marked = await client.get("/exam-prep/sessions/96/resume/");
    expect(marked.data.result.tasks).toHaveLength(3);
    expect(marked.data.result.tasks[2].grading).toEqual({ score: 0, max_score: 20, empty: true });
    // A session the exam fixtures do not know still reaches Practice 2's end.
    const practiceEnd = await client.post("/exam-prep/sessions/41/complete/");
    expect(practiceEnd.data).toMatchObject({ xp_earned: 20 });
  });

  it.each(EXAM_MODE_SCREENS.map((s) => [s.id, s.route]))("the %s frame runs on the fixtures", async (id, route) => {
    // jsdom has no media: the recording's cleanup pauses it.
    vi.spyOn(window.HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    const { unmount } = render(<FrameApp route={route} initial={DEFAULT_STATE} />);
    let topBar = ["exam-mode-co", "exam-mode-start"].includes(id) ? "TCF, Compréhension orale" : "TCF, Compréhension écrite";
    if (id.startsWith("exam-mode-ee")) topBar = "TCF, Expression écrite";
    if (id.startsWith("training-ee")) topBar = "Writing training";
    await screen.findByRole("heading", { name: topBar }, { timeout: 4000 });
    if (id === "training-ee-start") {
      expect(await screen.findByRole("button", { name: /^Task 3/ }, { timeout: 4000 })).toBeInTheDocument();
    }
    if (id === "training-ee") {
      expect(await screen.findByRole("button", { name: "I'm stuck" }, { timeout: 4000 })).toBeInTheDocument();
      expect(screen.getByRole("textbox", { name: "Your text for task 3" }).value).not.toBe("");
    }
    if (id === "exam-mode-start") {
      expect(await screen.findByRole("radio", { name: "With timer" }, { timeout: 4000 })).toBeChecked();
      expect(screen.getByText("Short test, up to 16 questions")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Resume the test in progress" })).toBeInTheDocument();
    }
    if (id === "exam-mode-paused") {
      expect(await screen.findByRole("heading", { name: "Test paused" }, { timeout: 4000 })).toBeInTheDocument();
      expect(screen.getByText("11:00 left.")).toBeInTheDocument();
      expect(screen.queryByRole("radiogroup")).not.toBeInTheDocument();
    }
    if (id === "exam-mode-review") expect(await screen.findByText("Score: 2 of 4", {}, { timeout: 4000 })).toBeInTheDocument();
    if (id === "exam-mode-co") expect(await screen.findByRole("button", { name: "Listen to the recording" }, { timeout: 4000 })).toBeInTheDocument();
    if (id === "exam-mode-ce") expect(await screen.findByText("Question 2", {}, { timeout: 4000 })).toBeInTheDocument();
    if (id === "exam-mode-ee-start") {
      expect(await screen.findByRole("radio", { name: "Full test" }, { timeout: 4000 })).toBeChecked();
    }
    if (id === "exam-mode-ee") {
      const area = await screen.findByRole("textbox", { name: "Your text for task 3" }, { timeout: 4000 });
      expect(area.value).not.toBe("");
      expect(screen.getAllByRole("article")).toHaveLength(2);
    }
    if (id === "exam-mode-ee-review") {
      expect(await screen.findByText("Empty task, 0 of 20", {}, { timeout: 4000 })).toBeInTheDocument();
      expect(screen.getByText("8.3 of 20")).toBeInTheDocument();
    }
    unmount();
  });

  it("the exam prep frame offers Mode examen on reading and writing and Reprendre on the running listening test", async () => {
    render(<FrameApp route="/exam-prep" initial={DEFAULT_STATE} />);
    await screen.findByRole("list", { name: "Exam sections" }, { timeout: 4000 });
    // Listening has a test running, so only reading and writing offer a new one.
    expect(screen.getAllByRole("link", { name: /Mode examen/ })).toHaveLength(2);
    expect(screen.getAllByRole("link", { name: /Reprendre/ })).toHaveLength(1);
  });

  it("PLACE_SCREENS holds the Practice 2 frames", () => {
    expect(PLACE_SCREENS).toEqual(expect.arrayContaining(PRACTICE2_SCREENS));
  });

  it("the mini-games frame shows the six games on the fixtures, with hosts and last results", async () => {
    render(<FrameApp route="/mini-games" initial={DEFAULT_STATE} />);
    const list = await screen.findByRole("list", { name: i18n.t("miniGames.listLabel") }, { timeout: 4000 });
    expect(within(list).getAllByRole("link")).toHaveLength(6);
    await within(list).findByText("with Grammar Coach", {}, { timeout: 4000 });
    await within(list).findByText("Last time: 7 of 10, yesterday", {}, { timeout: 4000 });
    expect(within(list).getAllByText("Not played yet")).toHaveLength(1);
    expect(within(list).getByText("Last time: all 6 pairs in 14 moves, 3 days ago")).toBeInTheDocument();
    // Listening's agent is not in the fixtures: its neutral mark shows.
    expect(list.querySelectorAll('[data-host-mark="neutral"]')).toHaveLength(1);
  });

  it("the exam section frame lists its exercises on the fixtures", async () => {
    render(<FrameApp route="/exam-prep/CE?level=B1" initial={DEFAULT_STATE} />);
    const list = await screen.findByRole("list", { name: "Exercises" }, { timeout: 4000 });
    expect(within(list).getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByRole("group", { name: "Level" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "B1" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Start practice (2 exercises)" })).toBeInTheDocument();
  });

  it("the exam fixtures answer a reading answer, a grade and the end of a session", async () => {
    const right = await client.post("/exam-prep/sessions/41/respond/", {
      exercise_id: 302,
      question_index: 0,
      answer: "Jeudi",
    });
    expect(right.data).toMatchObject({ is_correct: true, correct_answer: "Jeudi" });
    const wrong = await client.post("/exam-prep/sessions/41/respond/", { exercise_id: 302, question_index: 0, answer: "Mardi" });
    expect(wrong.data).toMatchObject({ is_correct: false, correct_answer: "Jeudi" });
    const queued = await client.post("/exam-prep/sessions/43/respond/", { exercise_id: 501, question_index: 0, answer: "Salut" });
    expect(queued.data).toMatchObject({ grading_status: "pending" });
    const graded = await client.get(`/exam-prep/responses/${queued.data.response_id}/grading/`);
    expect(graded.data).toMatchObject({ status: "done", grading: { score: 14, max_score: 20 } });
    const end = await client.post("/exam-prep/sessions/41/complete/");
    expect(end.data).toMatchObject({ cefr_estimate: "B1", xp_earned: 20 });
  });

  it("the word scramble frame starts a round on the fixtures", async () => {
    render(<FrameApp route="/mini-games/word-scramble" initial={DEFAULT_STATE} />);
    const tiles = await screen.findByRole("group", { name: "Letters" }, { timeout: 4000 });
    // The fixtures' first word, "le réfrigérateur": 13 tiles.
    expect(within(tiles).getAllByRole("button")).toHaveLength(13);
    expect(screen.getByRole("region", { name: "fridge" })).toBeInTheDocument();
  });

  it("the gender snap frame asks le or la on the fixtures", async () => {
    render(<FrameApp route="/mini-games/gender-snap" initial={DEFAULT_STATE} />);
    // The fixtures' first gendered word, "le réfrigérateur", without its article.
    expect(await screen.findByRole("region", { name: "réfrigérateur" }, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "The article" })).toBeInTheDocument();
  });

  it.each(PLACE_SCREENS.map((s) => [s.id, s.route]))("the place frame %s renders its page",async (_id, route) => {
    const { container } = render(<FrameApp route={route} initial={DEFAULT_STATE} />);
    expect(await screen.findByRole("main", {}, { timeout: 4000 })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/something went wrong/i);
  });

  it("the conjugation frame starts its drill on the fixtures", async () => {
    render(<FrameApp route="/practice/conjugation?verb=parler" initial={DEFAULT_STATE} />);
    expect(await screen.findByRole("textbox", {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText("parler · présent")).toBeInTheDocument();
  });

  it("the quiz frame asks its first question on the fixtures", async () => {
    render(<FrameApp route="/practice/quiz/1" initial={DEFAULT_STATE} />);
    const choices = await screen.findByRole("group", { name: "The choices" }, { timeout: 4000 });
    expect(choices.querySelectorAll("button")).toHaveLength(4);
    expect(screen.getByRole("region", { name: "Que veut dire « la boulangerie du coin » ?" })).toBeInTheDocument();
  });

  it("the grammar topic frame opens its topic on the fixtures", async () => {
    render(<FrameApp route="/grammar/topics/passe-compose-avoir" initial={DEFAULT_STATE} />);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Le passé composé avec avoir" }, { timeout: 4000 }),
    ).toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByText("sujet + avoir (présent) + participe passé")).toBeInTheDocument();
  });

  it("the review frame opens its review on the fixtures", async () => {
    render(<FrameApp route="/today/review?id=5" initial={DEFAULT_STATE} />);
    expect(await screen.findByRole("region", { name: "Review" }, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.getByText("2 of 4")).toBeInTheDocument();
    expect(screen.getByText("Que veut dire « emprunter un livre » ?")).toBeInTheDocument();
    expect(screen.getByText("elles sont passées")).toBeInTheDocument();
  });

  it.each(PATTERN_SCREENS.map((s) => [s.id, s.route]))("the %s frame renders its page", async (_id, route) => {
    const { container } = render(<FrameApp route={route} initial={DEFAULT_STATE} />);
    expect(await screen.findByRole("main", {}, { timeout: 4000 })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/something went wrong/i);
  });

  it("the board has both frames for each Read screen", () => {
    const { container } = render(<KitBoard />);
    expect(screen.getByRole("heading", { level: 3, name: "Places" })).toBeInTheDocument();
    expect(READ_SCREENS.map((s) => s.id)).toContain("read-lesson");
    expect(PLACE_SCREENS).toEqual(expect.arrayContaining(READ_SCREENS));
    for (const s of READ_SCREENS) {
      const frames = container.querySelectorAll(`iframe[data-screen="${s.id}"]`);
      expect([...frames].map((f) => f.getAttribute("width")), s.id).toEqual(["390", "1280"]);
      for (const f of frames) {
        const src = new URL(f.getAttribute("src"), "http://kit.test/kit.html");
        expect(src.searchParams.get("frame")).toBe(s.route);
        expect(src.searchParams.get("learner")).toBe(s.learner);
      }
    }
  });

  it.each(READ_SCREENS.map((s) => [s.id, s.route, s.learner]))("the %s frame renders its page", async (_id, route, learner) => {
    setLearner(learner);
    const { container } = render(<FrameApp route={route} initial={DEFAULT_STATE} />);
    expect(await screen.findByRole("main", {}, { timeout: 4000 })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { level: 1 }, { timeout: 4000 })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/something went wrong/i);
  });

  it("the lesson frame marks its words, one of them already saved", async () => {
    const user = userEvent.setup();
    setLearner("fr");
    render(<FrameApp route="/lesson/12" initial={DEFAULT_STATE} />);
    const words = await screen.findAllByRole("button", { name: "le panier" }, { timeout: 4000 });
    expect(words[0]).toHaveAttribute("aria-haspopup", "dialog");
    await user.click(words[0]);
    expect(await within(screen.getByRole("dialog")).findByRole("button", { name: "Saved" })).toHaveAttribute("aria-disabled", "true");
  });

  it("screens render with the fake client and no network", async () => {
    const xhr = vi.spyOn(XMLHttpRequest.prototype, "open");
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    render(<FrameApp route="/today/session" initial={DEFAULT_STATE} />);
    expect(await screen.findByText(TODAY_FR.article.title, {}, { timeout: 4000 })).toBeInTheDocument();
    // Mid-session: some questions already carry their correction.
    expect(screen.getByRole("heading", { name: "Practice" })).toBeInTheDocument();
    expect(xhr).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  // The board offers what Settings offers, from the same list.
  it("the control bar has every theme of the app", () => {
    render(<KitBoard />);
    const radios = within(screen.getByRole("group", { name: "Theme" })).getAllByRole("radio");
    expect(radios.map((r) => r.value)).toEqual(THEMES.map((theme) => theme.id));
    expect(readFrameParams("?frame=/today&theme=mountains").state.theme).toBe("mountains");
    expect(readFrameParams("?frame=/today&theme=mist").state.theme).toBe("mist");
    expect(readFrameParams("?frame=/today&theme=purple").state.theme).toBe("sky");
  });

  // Its time of day picks the picture, for the board and for its frames.
  it("the control bar shows a painted theme by day and by night", async () => {
    const user = userEvent.setup();
    render(<KitBoard />);
    const pick = (group, name) => user.click(within(screen.getByRole("group", { name: group })).getByRole("radio", { name }));
    const html = document.documentElement;
    await pick("Theme", "Mountains");
    // The board is a page like any other: the big picture is shown on it.
    expect(html).toHaveAttribute("data-page-focus", "false");
    expect(html).toHaveAttribute("data-sky-phase", "mountains-day");
    expect(html).not.toHaveClass("dark");
    await pick("Time of day", "Night");
    expect(html).toHaveAttribute("data-sky-phase", "mountains-night");
    expect(html).toHaveClass("dark");
  });

  it("the tokens show each painted theme by day and by night", () => {
    render(<KitBoard />);
    const scenes = THEMES.filter((theme) => theme.scene);
    const swatches = [...document.querySelectorAll("[data-scene-swatch]")];
    expect(swatches.map((el) => el.dataset.sceneSwatch)).toEqual(scenes.flatMap(({ id }) => [`${id}-day`, `${id}-night`]));
    expect(screen.getByText("Mountains, by day")).toBeInTheDocument();
    expect(screen.getByText("Mountains, by night")).toBeInTheDocument();
  });

  it("the control bar changes the sky and language", async () => {
    const user = userEvent.setup();
    const { container } = render(<KitBoard />);
    const frame = container.querySelector("iframe");
    const post = vi.spyOn(frame.contentWindow, "postMessage");

    await user.click(within(screen.getByRole("group", { name: "Time of day" })).getByRole("radio", { name: "Night" }));
    await user.click(within(screen.getByRole("group", { name: "Weather" })).getByRole("radio", { name: "Snow" }));
    const html = document.documentElement;
    expect(html).toHaveAttribute("data-sky-phase", "night");
    expect(html).toHaveAttribute("data-sky-weather", "snow");
    expect(html).toHaveClass("dark");
    expect(post).toHaveBeenLastCalledWith(
      { type: STATE_MESSAGE, state: expect.objectContaining({ phase: "night", weather: "snow" }) },
      "*",
    );

    await user.click(within(screen.getByRole("group", { name: "Theme" })).getByRole("radio", { name: "Forest" }));
    expect(html).toHaveAttribute("data-sky-phase", "forest");
    expect(html).toHaveAttribute("data-sky-weather", "clear");
    expect(html).toHaveClass("dark");
    await user.click(within(screen.getByRole("group", { name: "Theme" })).getByRole("radio", { name: "Day" }));
    expect(html).toHaveAttribute("data-sky-phase", "day");
    expect(html).not.toHaveClass("dark");

    await user.click(within(screen.getByRole("group", { name: "Language" })).getByRole("radio", { name: "Français" }));
    expect(await screen.findByRole("heading", { level: 2, name: "Écrans" })).toBeInTheDocument();
    expect(post).toHaveBeenLastCalledWith(
      { type: STATE_MESSAGE, state: expect.objectContaining({ lang: "fr", theme: "day" }) },
      "*",
    );
  });

  it("the pattern pieces show the states and an exercise's feedback on the sky", () => {
    render(<KitBoard />);
    const pieces = screen.getByRole("region", { name: "Pattern pieces" });
    expect(within(pieces).getAllByRole("alert").length).toBeGreaterThanOrEqual(3);
    expect(within(pieces).getAllByRole("button", { name: "Retry" }).length).toBeGreaterThanOrEqual(3);
    expect(within(pieces).getByText("je achète").closest("del")).not.toBeNull();
    expect(pieces.querySelectorAll("[data-exercise-feedback]")).toHaveLength(3);
  });

  it("a frame can start with the menu at the top or on the left, and keeps what Settings saves", async () => {
    expect(readFrameParams("?frame=/today&menu=left").menu).toBe("left");
    expect(readFrameParams("?frame=/today&menu=top").menu).toBe("top");
    expect(readFrameParams("?frame=/today&menu=right").menu).toBeNull();
    expect(readFrameParams("?frame=/today").menu).toBeNull();
    try {
      setKitPreferences({ menu_position: "left" });
      await expect(client.get("/users/me/")).resolves.toMatchObject({
        data: { preferences: { daily_reminder: true, menu_position: "left" } },
      });
      await client.patch("/users/me/", { preferences: { daily_reminder: true, menu_position: "top" } });
      await expect(client.get("/users/me/")).resolves.toMatchObject({ data: { preferences: { menu_position: "top" } } });
    } finally {
      setKitPreferences(null);
    }
    const { data } = await client.get("/users/me/");
    expect(data.preferences).toEqual({ daily_reminder: true });
  });

  it("a frame can hold or fail the fake API to show a page's states, the user still answering", async () => {
    expect(readFrameParams("?frame=/news/7&api=fail").api).toBe("fail");
    expect(readFrameParams("?frame=/news/7&api=wait").api).toBe("wait");
    expect(readFrameParams("?frame=/news/7&api=nonsense").api).toBeNull();
    try {
      setApiMode("fail");
      await expect(client.get("/news/7/")).rejects.toMatchObject({ response: { status: 503 } });
      await expect(client.get("/users/me/")).resolves.toMatchObject({ data: { username: "camille" } });
      setApiMode("wait");
      let settled = false;
      client.get("/news/7/").then(() => (settled = true), () => (settled = true));
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(settled).toBe(false);
    } finally {
      setApiMode(null);
    }
  });

  it("unknown URLs resolve empty", async () => {
    const log = vi.spyOn(console, "log");
    const warn = vi.spyOn(console, "warn");
    const error = vi.spyOn(console, "error");
    await expect(client.get("/kit/nothing-here/")).resolves.toEqual({ data: {} });
    await expect(client.post("/kit/nothing-here/", { a: 1 })).resolves.toEqual({ data: {} });
    await expect(client.delete("/kit/nothing-here/")).resolves.toEqual({ data: {} });
    expect(log).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    // The interceptors exist and do nothing.
    expect(() => client.interceptors.request.use(() => {})).not.toThrow();
    expect(() => client.interceptors.response.use(() => {}, () => {})).not.toThrow();
    // A known URL answers from the fixtures, for the learner the frame chose.
    expect((await client.get("/users/me/")).data).toMatchObject({ username: "camille", target_language: "fr", city: "Toronto" });
    setLearner("en");
    expect((await client.get("/users/me/")).data).toMatchObject({ target_language: "en" });
  });

  it("the production build has no kit", () => {
    const script = join(frontend, "scripts/checks/no-gallery-in-build.mjs");
    const dir = mkdtempSync(join(tmpdir(), "kit-check-"));
    try {
      writeFileSync(join(dir, "index-abc.js"), "console.log('app');");
      expect(spawnSync(process.execPath, [script, dir]).status).toBe(0);
      writeFileSync(join(dir, "kit-def.js"), 'el.setAttribute("data-ui-kit", "")');
      const leaked = spawnSync(process.execPath, [script, dir], { encoding: "utf8" });
      expect(leaked.status).toBe(1);
      expect(leaked.stderr).toContain("data-ui-kit");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    // The app never imports the kit or the old gallery.
    const app = readFileSync(join(frontend, "src/App.jsx"), "utf8");
    expect(app).not.toMatch(/kit\/|pages\/dev|dev\/ui/);
  });
});
