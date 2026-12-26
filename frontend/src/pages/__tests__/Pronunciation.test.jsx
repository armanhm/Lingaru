import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";

const auth = vi.hoisted(() => ({ user: { username: "camille", target_language: "fr" } }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../../api/client", () => ({ default: { get: vi.fn(), post: vi.fn() } }));
vi.mock("../../api/media", () => ({
  checkPronunciation: vi.fn(),
  generateTTS: vi.fn(),
}));

import client from "../../api/client";
import { checkPronunciation, generateTTS } from "../../api/media";
import { shellRoute } from "../../test/routeTable";
import Pronunciation from "../Pronunciation";

const BONJOUR = { id: 7, french: "bonjour", english: "hello", pronunciation: "bɔ̃.ʒuʁ" };
const MERCI = { id: 8, french: "merci", english: "thank you", pronunciation: "mɛʁ.si" };
const SCORE = { accuracy_score: 0.85, transcription: "bonjour", expected_text: "bonjour", feedback: "Nice." };

// No sound and no microphone in tests: stand-ins that record what is asked.
const made = [];
class FakeAudio {
  constructor(src) {
    this.src = src;
    this.play = vi.fn(() => Promise.resolve());
    this.pause = vi.fn();
    this.addEventListener = vi.fn();
    made.push(this);
  }
}

const recorders = [];
class FakeRecorder {
  static isTypeSupported() {
    return true;
  }
  constructor(stream, options) {
    this.stream = stream;
    this.options = options;
    this.state = "inactive";
    recorders.push(this);
  }
  start() {
    this.state = "recording";
  }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["x"]) });
    this.onstop?.();
  }
}

let track;
let getUserMedia;

function open() {
  return render(
    <MemoryRouter initialEntries={["/practice/pronunciation"]}>
      <Routes>
        <Route path="/practice/pronunciation" element={<Pronunciation />} />
      </Routes>
    </MemoryRouter>,
  );
}

async function record(user) {
  await user.click(await screen.findByRole("button", { name: en.practice.pronunciation.record }));
  return screen.findByRole("button", { name: en.practice.pronunciation.stop });
}

const keys = (o, prefix = "") =>
  Object.entries(o)
    .flatMap(([k, v]) => (v && typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]))
    .sort();

beforeEach(async () => {
  await i18n.changeLanguage("en");
  vi.clearAllMocks();
  made.length = 0;
  recorders.length = 0;
  auth.user = { username: "camille", target_language: "fr" };
  track = { stop: vi.fn() };
  getUserMedia = vi.fn(() => Promise.resolve({ getTracks: () => [track] }));
  vi.stubGlobal("Audio", FakeAudio);
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
  client.get.mockResolvedValue({ data: [structuredClone(BONJOUR)] });
  generateTTS.mockResolvedValue({ data: { audio_url: "/media/tts.mp3" } });
  checkPronunciation.mockResolvedValue({ data: structuredClone(SCORE) });
});
afterEach(async () => {
  vi.unstubAllGlobals();
  delete navigator.mediaDevices;
  await i18n.changeLanguage("en");
});

describe("Pronunciation", () => {
  it("is an exercise on the sky in focus", () => {
    expect(shellRoute("practice/pronunciation")).toEqual({
      element: "<Surface sky focus><Pronunciation /></Surface>",
      inGroup: false,
    });
  });

  it("shows the word, how it sounds and its meaning, and Listen plays it", async () => {
    const user = userEvent.setup();
    open();
    const card = await screen.findByRole("region", { name: "bonjour" });
    expect(card).toHaveTextContent("/bɔ̃.ʒuʁ/");
    expect(screen.getByText("/bɔ̃.ʒuʁ/")).toBeInTheDocument();
    expect(screen.getByText("hello")).toBeInTheDocument();
    expect(client.get).toHaveBeenCalledWith("/content/vocabulary/random/", { params: { count: 1 } });
    await user.click(screen.getByRole("button", { name: en.practice.pronunciation.listen }));
    expect(generateTTS).toHaveBeenCalledWith("bonjour", "fr");
    await waitFor(() => expect(made).toHaveLength(1));
    expect(made[0].src).toBe("/media/tts.mp3");
  });

  it("records on request and sends the recording with the word", async () => {
    const user = userEvent.setup();
    open();
    const stop = await record(user);
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    expect(checkPronunciation).not.toHaveBeenCalled();
    await user.click(stop);
    expect(checkPronunciation).toHaveBeenCalledWith(expect.any(Blob), "bonjour", 7);
    expect(await screen.findByText("85%")).toBeInTheDocument();
    expect(screen.getByText(en.practice.pronunciation.accuracy)).toBeInTheDocument();
    expect(screen.getByText(en.practice.pronunciation.heard).closest("p")).toHaveTextContent("bonjour");
    expect(screen.getByText(en.practice.pronunciation.expected).closest("p")).toHaveTextContent("bonjour");
    expect(screen.getByText("Nice.")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("region", { name: "bonjour" })).toHaveFocus());
    expect(track.stop).toHaveBeenCalled();
  });

  it("sends the recording at once when the recorder stops by itself", async () => {
    const user = userEvent.setup();
    open();
    await record(user);
    act(() => recorders[0].stop()); // the microphone unplugged, say
    expect(checkPronunciation).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("85%")).toBeInTheDocument();
  });

  it("colours the score by how close it was, and says it in words too", async () => {
    const user = userEvent.setup();
    checkPronunciation.mockResolvedValue({ data: { ...SCORE, accuracy_score: 0.4 } });
    open();
    await user.click(await record(user));
    expect(await screen.findByText("40%")).toHaveClass("text-err");
    expect(screen.getByText(en.practice.pronunciation.accuracy)).toBeInTheDocument();
  });

  it("Try again clears the result; Next word loads another word", async () => {
    const user = userEvent.setup();
    open();
    await user.click(await record(user));
    await user.click(await screen.findByRole("button", { name: en.practice.pronunciation.tryAgain }));
    expect(screen.queryByText("85%")).toBeNull();
    expect(screen.getByRole("button", { name: en.practice.pronunciation.record })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole("region", { name: "bonjour" })).toHaveFocus());

    await user.click(await record(user));
    client.get.mockResolvedValueOnce({ data: [structuredClone(MERCI)] });
    await user.click(await screen.findByRole("button", { name: en.practice.pronunciation.next }));
    const merci = await screen.findByRole("region", { name: "merci" });
    expect(screen.queryByText("85%")).toBeNull();
    await waitFor(() => expect(merci).toHaveFocus());
    expect(client.get).toHaveBeenCalledTimes(2);
  });

  it("a refused microphone says how to allow it", async () => {
    const user = userEvent.setup();
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error("no"), { name: "NotAllowedError" }));
    open();
    await user.click(await screen.findByRole("button", { name: en.practice.pronunciation.record }));
    expect(await screen.findByText(en.practice.pronunciation.denied)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: en.practice.pronunciation.record })).toBeInTheDocument();
    expect(recorders).toHaveLength(0);
  });

  it("a check that fails says so and lets the learner record again", async () => {
    const user = userEvent.setup();
    checkPronunciation.mockRejectedValueOnce(new Error("offline"));
    open();
    await user.click(await record(user));
    expect(await screen.findByRole("alert")).toHaveTextContent(en.practice.pronunciation.checkError);
    expect(screen.getByRole("button", { name: en.practice.pronunciation.record })).toBeInTheDocument();
    await user.click(await record(user));
    expect(await screen.findByText("85%")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("leaving while recording turns the microphone off", async () => {
    const user = userEvent.setup();
    const { unmount } = open();
    await record(user);
    unmount();
    expect(track.stop).toHaveBeenCalled();
    expect(recorders[0].state).toBe("inactive");
    expect(checkPronunciation).not.toHaveBeenCalled();
  });

  it("leaving before the microphone answers turns it off when it does", async () => {
    const user = userEvent.setup();
    let grant;
    getUserMedia.mockReturnValueOnce(new Promise((resolve) => { grant = resolve; }));
    const { unmount } = open();
    await user.click(await screen.findByRole("button", { name: en.practice.pronunciation.record }));
    unmount();
    grant({ getTracks: () => [track] });
    await waitFor(() => expect(track.stop).toHaveBeenCalled());
    expect(recorders).toHaveLength(0);
  });

  it("says so when there is no word", async () => {
    client.get.mockResolvedValueOnce({ data: [] });
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent(en.practice.pronunciation.noWords);
    expect(screen.getByRole("button", { name: en.common.retry })).toBeInTheDocument();
  });

  it("a word that cannot load shows an error with Retry", async () => {
    const user = userEvent.setup();
    client.get.mockRejectedValueOnce(new Error("offline"));
    open();
    expect(await screen.findByRole("alert")).toHaveTextContent(en.practice.pronunciation.loadError);
    expect(screen.getByRole("link", { name: en.exercise.leave })).toHaveAttribute("href", "/practice");
    await user.click(screen.getByRole("button", { name: en.common.retry }));
    const card = await screen.findByRole("region", { name: "bonjour" });
    await waitFor(() => expect(card).toHaveFocus());
    expect(client.get).toHaveBeenCalledTimes(2);
  });

  it("a learner of English sees it is coming, with the assistant and the way back", () => {
    auth.user = { username: "lea", target_language: "en" };
    open();
    expect(screen.getByText(en.common.comingSoonForEnglish)).toBeInTheDocument();
    expect(screen.getByText(en.common.askAssistantInstead)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.practice.pronunciation.openAssistant })).toHaveAttribute("href", "/assistant");
    expect(screen.getByRole("link", { name: en.common.backToPractice })).toHaveAttribute("href", "/practice");
    expect(screen.getByRole("link", { name: en.exercise.leave })).toHaveAttribute("href", "/practice");
    expect(client.get).not.toHaveBeenCalled();
  });

  it("speaks French with tu, with the same keys", async () => {
    expect(keys(fr.practice.pronunciation)).toEqual(keys(en.practice.pronunciation));
    await i18n.changeLanguage("fr");
    open();
    expect(screen.getByRole("heading", { name: fr.practice.pronunciation.title })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: fr.practice.pronunciation.record })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: fr.practice.pronunciation.listen })).toBeInTheDocument();
  });
});
