import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";

const auth = vi.hoisted(() => ({ user: { username: "camille", target_language: "fr" } }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../../api/media", () => ({
  startDictation: vi.fn(),
  checkDictation: vi.fn(),
}));

import { startDictation, checkDictation } from "../../api/media";
import { shellRoute } from "../../test/routeTable";
import Dictation from "../Dictation";

// No sound in tests: every Audio made is kept, with what it was asked to play.
const made = [];
class FakeAudio {
  constructor(src) {
    this.src = src;
    this.play = vi.fn(() => Promise.resolve());
    this.pause = vi.fn();
    made.push(this);
  }
}

const CLIP = { data: { audio_clip: { id: 3, audio_url: "/media/clip-3.mp3" } } };
const WRONG = { correct: false, expected: "Le chat dort.", user_text: "Le chat dor.", accuracy: 0.82, xp_earned: 5 };

function open() {
  return render(
    <MemoryRouter initialEntries={["/practice/dictation"]}>
      <Routes>
        <Route path="/practice/dictation" element={<Dictation />} />
      </Routes>
    </MemoryRouter>,
  );
}

async function start(user) {
  await user.click(screen.getByRole("button", { name: en.practice.dictation.start }));
  return screen.findByRole("textbox");
}

const keys = (o, prefix = "") =>
  Object.entries(o)
    .flatMap(([k, v]) => (v && typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]))
    .sort();

beforeEach(async () => {
  await i18n.changeLanguage("en");
  vi.clearAllMocks();
  made.length = 0;
  vi.stubGlobal("Audio", FakeAudio);
  auth.user = { username: "camille", target_language: "fr" };
  startDictation.mockResolvedValue(structuredClone(CLIP));
  checkDictation.mockResolvedValue({ data: structuredClone(WRONG) });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await i18n.changeLanguage("en");
});

describe("Dictation", () => {
  it("is an exercise on the sky in focus", () => {
    expect(shellRoute("practice/dictation")).toEqual({
      element: "<Surface sky focus><Dictation /></Surface>",
      inGroup: false,
    });
  });

  it("starts on request, plays the clip once and offers Replay", async () => {
    const user = userEvent.setup();
    open();
    expect(startDictation).not.toHaveBeenCalled();
    const field = await start(user);
    expect(startDictation).toHaveBeenCalledTimes(1);
    expect(made).toHaveLength(1);
    expect(made[0].src).toBe("/media/clip-3.mp3");
    expect(made[0].play).toHaveBeenCalledTimes(1);
    expect(field).toHaveFocus();
    expect(field).toHaveAccessibleName(en.practice.dictation.typeLabel);

    await user.click(screen.getByRole("button", { name: en.practice.dictation.replay }));
    expect(made).toHaveLength(2);
    expect(made[1].src).toBe("/media/clip-3.mp3");
    expect(made[1].play).toHaveBeenCalledTimes(1);
  });

  it("checks the typed sentence, trimmed, and shows the result in the card", async () => {
    const user = userEvent.setup();
    open();
    const field = await start(user);
    await user.type(field, "  Le chat dort.  {Enter}");
    expect(checkDictation).toHaveBeenCalledWith(3, "Le chat dort.");
    // A busy CI runner can take over a second to settle the result: allow 3 s.
    expect(await screen.findByText(en.exercise.feedback.wrong, {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByText("Le chat dor.").closest("del")).not.toBeNull();
    expect(screen.getByText("Le chat dort.").closest("ins")).not.toBeNull();
    expect(screen.getByText("82%")).toBeInTheDocument();
    expect(screen.getByText(en.practice.dictation.accuracy, { exact: false })).toBeInTheDocument();
    expect(await screen.findByText(i18n.t("practice.dictation.xpSession", { xp: 5 }), {}, { timeout: 3000 })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("region")).toHaveFocus(), { timeout: 3000 });
  });

  it("Next sentence starts a new clip", async () => {
    const user = userEvent.setup();
    open();
    const field = await start(user);
    await user.type(field, "Le chat dort.{Enter}");
    await user.click(await screen.findByRole("button", { name: en.practice.dictation.next }));
    const next = await screen.findByRole("textbox");
    expect(startDictation).toHaveBeenCalledTimes(2);
    expect(next).toHaveValue("");
    expect(next).toHaveFocus();
    expect(made).toHaveLength(2);
  });

  it("Enter after the result starts the next sentence", async () => {
    const user = userEvent.setup();
    open();
    const field = await start(user);
    await user.type(field, "Le chat dort.{Enter}");
    await screen.findByText(en.exercise.feedback.wrong);
    await waitFor(() => expect(screen.getByRole("region")).toHaveFocus());
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("textbox")).toHaveFocus();
    expect(startDictation).toHaveBeenCalledTimes(2);
  });

  it("a start that fails shows the error with Retry, which starts again", async () => {
    const user = userEvent.setup();
    startDictation.mockRejectedValueOnce(new Error("offline"));
    open();
    await user.click(screen.getByRole("button", { name: en.practice.dictation.start }));
    expect(await screen.findByRole("alert")).toHaveTextContent(en.practice.dictation.startError);
    await waitFor(() => expect(screen.getByRole("region")).toHaveFocus());
    // Leave is there in every state.
    expect(screen.getByRole("link", { name: en.exercise.leave })).toHaveAttribute("href", "/practice");
    await user.click(screen.getByRole("button", { name: en.common.retry }));
    expect(await screen.findByRole("textbox")).toHaveFocus();
    expect(startDictation).toHaveBeenCalledTimes(2);
    expect(made).toHaveLength(1);
  });

  it("a check that fails keeps the typed sentence and says so", async () => {
    const user = userEvent.setup();
    checkDictation.mockRejectedValueOnce(new Error("offline"));
    open();
    const field = await start(user);
    await user.type(field, "Le chat dort.{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(en.practice.dictation.checkError);
    expect(screen.getByRole("textbox")).toHaveValue("Le chat dort.");

    // Editing the sentence clears the alert; checking again works.
    await user.type(screen.getByRole("textbox"), " ");
    expect(screen.queryByRole("alert")).toBeNull();
    await user.click(screen.getByRole("button", { name: en.practice.dictation.check }));
    expect(await screen.findByText(en.exercise.feedback.wrong)).toBeInTheDocument();
    expect(checkDictation).toHaveBeenCalledTimes(2);
  });

  it("offers the next sentence when this one cannot be checked any more", async () => {
    const user = userEvent.setup();
    checkDictation.mockRejectedValueOnce(
      Object.assign(new Error("gone"), { response: { status: 404, data: { detail: "Audio clip not found." } } }),
    );
    open();
    const field = await start(user);
    expect(screen.queryByRole("button", { name: en.practice.dictation.next })).toBeNull();
    await user.type(field, "Le chat dort.{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(en.practice.dictation.gone);

    await user.click(screen.getByRole("button", { name: en.practice.dictation.next }));
    expect(await screen.findByRole("textbox")).toHaveValue("");
    expect(startDictation).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: en.practice.dictation.next })).toBeNull();
  });

  // Check stays focusable while it works, so a failed check leaves focus on it.
  it("Check keeps focus while it checks and after a check that fails", async () => {
    const user = userEvent.setup();
    let fail;
    checkDictation.mockReturnValueOnce(new Promise((_resolve, reject) => (fail = reject)));
    open();
    const field = await start(user);
    await user.type(field, "Le chat dort.");
    const check = screen.getByRole("button", { name: en.practice.dictation.check });
    await user.click(check);
    expect(check).toHaveFocus();
    expect(check).toHaveAttribute("aria-disabled", "true");
    expect(check).toBeEnabled();
    await user.click(check);
    expect(checkDictation).toHaveBeenCalledTimes(1);

    fail(new Error("offline"));
    expect(await screen.findByRole("alert")).toHaveTextContent(en.practice.dictation.checkError);
    expect(check).toHaveFocus();
    expect(check).not.toHaveAttribute("aria-disabled");
  });

  it("an empty sentence cannot be checked", async () => {
    const user = userEvent.setup();
    open();
    const field = await start(user);
    await user.type(field, "   {Enter}");
    expect(screen.getByRole("button", { name: en.practice.dictation.check })).toBeDisabled();
    expect(checkDictation).not.toHaveBeenCalled();
  });

  it("sends one sentence however fast Check is pressed twice", async () => {
    const user = userEvent.setup();
    checkDictation.mockReturnValue(new Promise(() => {}));
    open();
    const field = await start(user);
    await user.type(field, "Le chat dort.");
    const form = field.closest("form");
    fireEvent.submit(form);
    fireEvent.submit(form);
    await user.click(screen.getByRole("button", { name: en.practice.dictation.check }));
    expect(checkDictation).toHaveBeenCalledTimes(1);
  });

  it("says so quietly while a slow check is on its way", async () => {
    const user = userEvent.setup();
    let answer;
    checkDictation.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    open();
    const field = await start(user);
    await user.type(field, "Le chat dort.{Enter}");
    expect(screen.getByRole("status")).toHaveTextContent(en.practice.dictation.checking);
    expect(screen.getByRole("button", { name: en.practice.dictation.check })).toHaveAttribute("aria-disabled", "true");
    answer({ data: structuredClone(WRONG) });
    expect(await screen.findByText(en.exercise.feedback.wrong)).toBeInTheDocument();
    expect(screen.queryByText(en.practice.dictation.checking)).toBeNull();
  });

  it("stops the clip when leaving", async () => {
    const user = userEvent.setup();
    const { unmount } = open();
    await start(user);
    unmount();
    expect(made.at(-1).pause).toHaveBeenCalled();
  });

  it("plays nothing when the clip arrives after leaving", async () => {
    const user = userEvent.setup();
    let arrive;
    startDictation.mockReturnValue(new Promise((resolve) => { arrive = resolve; }));
    const { unmount } = open();
    await user.click(screen.getByRole("button", { name: en.practice.dictation.start }));
    unmount();
    arrive(structuredClone(CLIP));
    await new Promise((r) => setTimeout(r, 0));
    expect(made).toHaveLength(0);
  });

  it("a learner of English sees it is coming, with the assistant and the way back", () => {
    auth.user = { username: "lea", target_language: "en" };
    open();
    expect(screen.getByText(en.common.comingSoonForEnglish)).toBeInTheDocument();
    expect(screen.getByText(en.common.askAssistantInstead)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.practice.dictation.openAssistant })).toHaveAttribute("href", "/assistant");
    expect(screen.getByRole("link", { name: en.common.backToPractice })).toHaveAttribute("href", "/practice");
    expect(screen.getByRole("link", { name: en.exercise.leave })).toHaveAttribute("href", "/practice");
    expect(startDictation).not.toHaveBeenCalled();
  });

  it("speaks French with tu, with the same keys", async () => {
    expect(keys(fr.practice.dictation)).toEqual(keys(en.practice.dictation));
    await i18n.changeLanguage("fr");
    open();
    expect(screen.getByRole("heading", { name: fr.practice.dictation.title })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: fr.practice.dictation.start })).toBeInTheDocument();
    expect(screen.getByText(fr.practice.dictation.readyLine)).toBeInTheDocument();
  });
});
