import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import en from "../../locales/en.json";

/*
 * The Assistant's chat corrections: the page asks for the check of the
 * learner's last message until it is done or half a minute passes, draws
 * each correction under the learner's bubble, and lets the learner say "Not
 * a mistake". The API is a stand-in (nothing calls a real AI service) and the
 * clock is fake, so the poll moves only when a test moves it. The made-up
 * conversations are Camille's.
 */

const api = vi.hoisted(() => ({
  getAutomaticLevel: vi.fn(() => Promise.resolve({ data: { automatic: "B1" } })),
  sendChatMessage: vi.fn(),
  getConversations: vi.fn(),
  getConversation: vi.fn(),
  sendImageQuery: vi.fn(),
  sendVoiceChat: vi.fn(),
  getMessageCorrections: vi.fn(),
  dismissCorrection: vi.fn(),
}));
const memory = vi.hoisted(() => ({
  deleteMemoryNote: vi.fn(),
  getMemoryCount: vi.fn(),
  listMemoryNotes: vi.fn(),
}));
const auth = vi.hoisted(() => ({
  user: { username: "camille", mode: "general", target_language: "fr" },
  logout: () => {},
}));

vi.mock("../../api/assistant", () => api);
vi.mock("../../api/memory", () => memory);
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../../contexts/SkyContext", () => ({
  useSky: () => ({ phase: "night", weather: "clear", dark: true, theme: "sky", setTheme: vi.fn() }),
}));
vi.mock("../../components/OnboardingModal", () => ({ default: () => null }));
vi.mock("../../hooks/useVoiceRecorder", () => ({
  default: () => ({ isRecording: false, startRecording: vi.fn(), stopRecording: vi.fn() }),
}));

import Assistant from "../Assistant";
import Layout from "../../components/Layout";
import Surface from "../../components/shell/Surface";
import { GIVE_UP_MS, POLL_MS } from "../assistant/useCorrectionsPoll";

const CONVERSATIONS = [
  { id: 3, title: "Le week-end", message_count: 2 },
  { id: 2, title: "Au café", message_count: 2 },
];
const THREADS = {
  3: [
    { id: 30, role: "user", content: "Ce week-end, je vais au marché.", corrections: [], correction_status: "done" },
    { id: 31, role: "assistant", content: "Super **plan** ! Et tu vas acheter quoi ?", corrections: [], correction_status: "" },
  ],
  2: [
    { id: 20, role: "user", content: "Un café, s'il vous plaît.", corrections: [], correction_status: "" },
    { id: 21, role: "assistant", content: "Tout de suite !", corrections: [], correction_status: "" },
  ],
};
const ELISION = {
  id: "c1",
  original: "je achète",
  corrected: "j'achète",
  reason: "Devant une voyelle, je devient j'.",
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/assistant"]}>
      <Routes>
        <Route element={<Layout />}>
          <Route
            path="assistant"
            element={
              <Surface sky fill>
                <Assistant />
              </Surface>
            }
          />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

const field = () => screen.getByRole("textbox", { name: en.assistant.composer.fieldLabel });
const log = () => screen.getByRole("log", { name: en.assistant.title });
const pageBar = () => screen.getByRole("heading", { level: 1 }).closest("div.shrink-0");
// Moves the fake clock and lets the answers it releases settle.
const wait = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));
const struck = () => within(log()).queryAllByText("je achète").find((el) => el.closest("del")) || null;

// A promise the test settles when it chooses.
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
const sideList = () => screen.getByRole("navigation", { name: en.assistant.recentSessions });

async function resumed() {
  return within(log()).findByText("Ce week-end, je vais au marché.");
}

// Sends a message whose check is still running (message 77).
async function sendChecked(user) {
  await user.type(field(), "Ce soir je achète du pain.{Enter}");
  await within(log()).findByText("parfait");
}

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  URL.createObjectURL = vi.fn(() => "blob:preview");
  URL.revokeObjectURL = vi.fn();
});

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  vi.clearAllMocks();
  api.getConversations.mockResolvedValue({ data: { results: structuredClone(CONVERSATIONS) } });
  api.getConversation.mockImplementation(async (id) => ({ data: { id, messages: structuredClone(THREADS[id]) } }));
  api.sendChatMessage.mockResolvedValue({
    data: {
      reply: "Du pain, **parfait**.",
      conversation_id: 3,
      provider: "fake",
      blocks: [],
      user_message_id: 77,
      corrections_pending: true,
    },
  });
  api.getMessageCorrections.mockResolvedValue({ data: { status: "pending", corrections: [] } });
  api.dismissCorrection.mockResolvedValue({ data: { corrections: [] } });
  memory.getMemoryCount.mockResolvedValue(0);
  memory.listMemoryNotes.mockResolvedValue({ data: [] });
});

afterEach(() => {
  vi.useRealTimers();
});

const setup = () => userEvent.setup({ advanceTimers: vi.advanceTimersByTime });

describe("Assistant: corrections under the learner's message", () => {
  it("polls until the corrections arrive, then shows them under the learner's bubble", async () => {
    const user = setup();
    api.getMessageCorrections
      .mockResolvedValueOnce({ data: { status: "pending", corrections: [] } })
      .mockResolvedValueOnce({ data: { status: "done", corrections: [ELISION] } });
    renderPage();
    await resumed();
    await sendChecked(user);
    expect(struck()).toBeNull();

    await wait(POLL_MS);
    expect(api.getMessageCorrections).toHaveBeenCalledTimes(1);
    expect(struck()).toBeNull();
    await wait(POLL_MS);
    expect(api.getMessageCorrections).toHaveBeenCalledTimes(2);
    expect(api.getMessageCorrections).toHaveBeenNthCalledWith(1, 77);
    expect(api.getMessageCorrections).toHaveBeenNthCalledWith(2, 77);

    // The struck part sits in the footer of the learner's row, not in a bubble.
    const del = struck();
    expect(del).not.toBeNull();
    const row = del.closest("[data-bubble-row]");
    expect(row.querySelector("[data-bubble]")).toHaveAttribute("data-bubble", "me");
    expect(del.closest("[data-bubble]")).toBeNull();
    expect(within(row).getByText("j'achète").closest("ins")).not.toBeNull();
    expect(within(row).getByText(ELISION.reason)).toBeInTheDocument();
    expect(within(row).getByText("1 correction")).toBeInTheDocument();
    // The wrong part stays underlined in the learner's text.
    expect(row.querySelector("[data-bubble] .underline-wavy")).toHaveTextContent("je achète");

    // Done: no further call.
    await wait(GIVE_UP_MS);
    expect(api.getMessageCorrections).toHaveBeenCalledTimes(2);
  });

  it("gives up after 30 seconds of pending", async () => {
    const user = setup();
    renderPage();
    await resumed();
    await sendChecked(user);
    await wait(GIVE_UP_MS);
    const calls = api.getMessageCorrections.mock.calls.length;
    expect(calls).toBeGreaterThan(1);
    expect(calls).toBeLessThanOrEqual(GIVE_UP_MS / POLL_MS);
    await wait(60000);
    expect(api.getMessageCorrections).toHaveBeenCalledTimes(calls);
    expect(struck()).toBeNull();
  });

  it("counts a failed request toward the time, and keeps quiet about it", async () => {
    const user = setup();
    api.getMessageCorrections.mockRejectedValue(new Error("offline"));
    renderPage();
    await resumed();
    await sendChecked(user);
    await wait(GIVE_UP_MS);
    const calls = api.getMessageCorrections.mock.calls.length;
    await wait(60000);
    expect(api.getMessageCorrections).toHaveBeenCalledTimes(calls);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("stops at a failed check without a word", async () => {
    const user = setup();
    api.getMessageCorrections.mockResolvedValueOnce({ data: { status: "failed", corrections: [] } });
    renderPage();
    await resumed();
    await sendChecked(user);
    await wait(60000);
    expect(api.getMessageCorrections).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("stops polling when the learner opens another conversation", async () => {
    const user = setup();
    renderPage();
    await resumed();
    await sendChecked(user);
    await wait(POLL_MS);
    expect(api.getMessageCorrections).toHaveBeenCalledTimes(1);

    // Whatever a late answer says, it would name the café chat's words.
    api.getMessageCorrections.mockResolvedValue({
      data: { status: "done", corrections: [{ id: "c9", original: "Un café", corrected: "Une café", reason: "Made up." }] },
    });
    await user.click(within(screen.getByRole("navigation", { name: en.assistant.recentSessions })).getByRole("button", { name: "Au café" }));
    await within(log()).findByText("Tout de suite !");
    await wait(60000);
    expect(api.getMessageCorrections).toHaveBeenCalledTimes(1);
    expect(log().querySelector("del")).toBeNull();
    expect(within(log()).queryByText("Une café")).toBeNull();
  });

  it("stops polling when the learner starts a new chat", async () => {
    const user = setup();
    renderPage();
    await resumed();
    await sendChecked(user);
    await user.click(within(screen.getByRole("navigation", { name: en.assistant.recentSessions })).getByRole("button", { name: en.assistant.newChat }));
    await wait(60000);
    expect(api.getMessageCorrections).not.toHaveBeenCalled();
  });

  it("stops polling when the page goes away", async () => {
    const user = setup();
    const { unmount } = renderPage();
    await resumed();
    await sendChecked(user);
    unmount();
    await wait(60000);
    expect(api.getMessageCorrections).not.toHaveBeenCalled();
  });

  it("does not scroll the thread when corrections arrive", async () => {
    const user = setup();
    api.getMessageCorrections.mockResolvedValueOnce({ data: { status: "done", corrections: [ELISION] } });
    renderPage();
    await resumed();
    const before = Element.prototype.scrollIntoView.mock.calls.length;
    await sendChecked(user);
    // The reply scrolled the thread down.
    const afterReply = Element.prototype.scrollIntoView.mock.calls.length;
    expect(afterReply).toBeGreaterThan(before);
    await wait(POLL_MS);
    expect(struck()).not.toBeNull();
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(afterReply);
  });

  it("still scrolls to the end of a conversation opened with as many messages as the last", async () => {
    const user = setup();
    renderPage();
    await resumed();
    const before = Element.prototype.scrollIntoView.mock.calls.length;
    await user.click(within(sideList()).getByRole("button", { name: "Au café" }));
    await within(log()).findByText("Tout de suite !");
    expect(Element.prototype.scrollIntoView.mock.calls.length).toBeGreaterThan(before);
  });

  it("a reply that comes back after the learner opened another chat stays out of it", async () => {
    const user = setup();
    const late = deferred();
    api.sendChatMessage.mockReturnValueOnce(late.promise);
    renderPage();
    await resumed();
    await user.type(field(), "Ce soir je achète du pain.{Enter}");
    await user.click(within(sideList()).getByRole("button", { name: "Au café" }));
    await within(log()).findByText("Tout de suite !");
    late.resolve({
      data: { reply: "Du pain, **parfait**.", conversation_id: 3, provider: "fake", blocks: [], user_message_id: 77, corrections_pending: true },
    });
    await wait(0);
    expect(within(log()).queryByText("parfait")).toBeNull();
    // The café chat stays the open one, and the field is free again.
    expect(within(sideList()).getByRole("button", { name: "Au café" })).toHaveAttribute("aria-current", "true");
    expect(field()).toBeEnabled();
    await wait(60000);
    expect(api.getMessageCorrections).not.toHaveBeenCalled();
  });

  it("an image answer that comes back after the learner opened another chat stays out of it", async () => {
    const user = setup();
    const late = deferred();
    api.sendImageQuery.mockReturnValueOnce(late.promise);
    const { container } = renderPage();
    await resumed();
    await user.upload(container.querySelector('input[type="file"]'), new File(["img"], "boulangerie.png", { type: "image/png" }));
    await user.click(screen.getByRole("button", { name: en.assistant.composer.send }));
    await user.click(within(sideList()).getByRole("button", { name: "Au café" }));
    await within(log()).findByText("Tout de suite !");
    late.resolve({ data: { ai_response: "C'est une boulangerie.", conversation_id: 3 } });
    await wait(0);
    expect(within(log()).queryByText("C'est une boulangerie.")).toBeNull();
    expect(within(sideList()).getByRole("button", { name: "Au café" })).toHaveAttribute("aria-current", "true");
  });

  it("a conversation that opens after a later one was opened shows nothing of it", async () => {
    const user = setup();
    const slow = deferred();
    api.getConversation.mockImplementation(async (id) =>
      id === 2 ? slow.promise : { data: { id, messages: structuredClone(THREADS[id]) } },
    );
    renderPage();
    await resumed();
    await user.click(within(sideList()).getByRole("button", { name: "Au café" }));
    await user.click(within(sideList()).getByRole("button", { name: "Le week-end" }));
    await wait(0);
    const cafe = structuredClone(THREADS[2]);
    cafe[0].correction_status = "pending";
    slow.resolve({ data: { id: 2, messages: cafe } });
    await wait(0);
    expect(within(log()).queryByText("Un café, s'il vous plaît.")).toBeNull();
    expect(within(log()).getByText("Ce week-end, je vais au marché.")).toBeInTheDocument();
    expect(within(sideList()).getByRole("button", { name: "Le week-end" })).toHaveAttribute("aria-current", "true");
    await wait(60000);
    expect(api.getMessageCorrections).not.toHaveBeenCalled();
  });

  it("an @agent turn, which the server does not check, never polls", async () => {
    api.sendChatMessage.mockResolvedValueOnce({
      data: { reply: "Du pain, **parfait**.", conversation_id: 3, blocks: [], user_message_id: 77, corrections_pending: false },
    });
    const user = setup();
    renderPage();
    await resumed();
    await user.type(field(), "@gram");
    await user.keyboard("{Enter}");
    await user.type(field(), "le subjonctif{Enter}");
    await within(log()).findByText("parfait");
    expect(api.sendChatMessage).toHaveBeenCalledTimes(1);
    expect(api.sendChatMessage.mock.calls[0][4]).toEqual({ mention: "grammar" });
    await wait(60000);
    expect(api.getMessageCorrections).not.toHaveBeenCalled();
  });

  it("a plain turn sends as before, three arguments", async () => {
    const user = setup();
    renderPage();
    await resumed();
    await sendChecked(user);
    expect(api.sendChatMessage).toHaveBeenCalledWith("Ce soir je achète du pain.", "conversation", 3);
  });
});

describe("Assistant: stored corrections and Not a mistake", () => {
  const corrected = () => ({
    data: {
      id: 3,
      messages: [
        { id: 77, role: "user", content: "Ce soir je achète du pain.", corrections: [ELISION], correction_status: "done" },
        { id: 78, role: "assistant", content: "Du pain, **parfait**.", corrections: [], correction_status: "" },
      ],
    },
  });

  it("a loaded conversation shows its stored corrections", async () => {
    api.getConversation.mockResolvedValueOnce(corrected());
    renderPage();
    await within(log()).findByText("parfait");
    const del = struck();
    expect(del).not.toBeNull();
    expect(del.closest("[data-bubble]")).toBeNull();
    expect(within(log()).getByText("1 correction")).toBeInTheDocument();
    expect(within(pageBar()).getByRole("button", { name: `${en.assistant.header.corrections} 1` })).toBeInTheDocument();
    await wait(60000);
    expect(api.getMessageCorrections).not.toHaveBeenCalled();
  });

  it("watches a loaded conversation whose last message is still being checked", async () => {
    const pending = corrected();
    pending.data.messages[0] = { ...pending.data.messages[0], corrections: [], correction_status: "pending" };
    api.getConversation.mockResolvedValueOnce(pending);
    api.getMessageCorrections.mockResolvedValueOnce({ data: { status: "done", corrections: [ELISION] } });
    renderPage();
    await within(log()).findByText("parfait");
    expect(struck()).toBeNull();
    await wait(POLL_MS);
    expect(api.getMessageCorrections).toHaveBeenCalledWith(77);
    expect(struck()).not.toBeNull();
  });

  it("Not a mistake removes the correction everywhere and returns focus to the field", async () => {
    const user = setup();
    api.getConversation.mockResolvedValueOnce(corrected());
    renderPage();
    await within(log()).findByText("parfait");
    await user.click(within(log()).getByRole("button", { name: en.chat.correction.notAMistake }));
    expect(api.dismissCorrection).toHaveBeenCalledWith(77, "c1");

    expect(struck()).toBeNull();
    expect(log().querySelector(".underline-wavy")).toBeNull();
    expect(within(log()).queryByText("1 correction")).toBeNull();
    expect(within(log()).getByText("Ce soir je achète du pain.")).toBeInTheDocument();
    expect(field()).toHaveFocus();

    await user.click(within(pageBar()).getByRole("button", { name: `${en.assistant.header.corrections} 0` }));
    const drawer = screen.getByRole("dialog", { name: en.assistant.drawer.erreursTitle });
    expect(within(drawer).getByText(en.assistant.drawer.noMistakes)).toBeInTheDocument();
  });

  it("Not a mistake keeps the focus while it runs, ignores a second press, and keeps it on a failure", async () => {
    const user = setup();
    const pending = deferred();
    api.getConversation.mockResolvedValueOnce(corrected());
    api.dismissCorrection.mockReturnValueOnce(pending.promise);
    renderPage();
    await within(log()).findByText("parfait");
    const button = within(log()).getByRole("button", { name: en.chat.correction.notAMistake });
    await user.click(button);
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).toHaveFocus();
    await user.click(button);
    expect(api.dismissCorrection).toHaveBeenCalledTimes(1);
    pending.reject(new Error("offline"));
    expect(await screen.findByRole("alert")).toHaveTextContent(en.assistant.errors.dismissFailed);
    expect(button).toHaveFocus();
    expect(button).not.toHaveAttribute("aria-disabled");
  });

  it("two Not a mistake answering out of order leave both corrections gone", async () => {
    const user = setup();
    const second = { id: "c2", original: "du pain", corrected: "de pain", reason: "Made up." };
    const thread = corrected();
    thread.data.messages[0].corrections = [ELISION, second];
    api.getConversation.mockResolvedValueOnce(thread);
    const answers = { c1: deferred(), c2: deferred() };
    api.dismissCorrection.mockImplementation((_id, cid) => answers[cid].promise);
    renderPage();
    await within(log()).findByText("2 corrections");
    const [first, other] = within(log()).getAllByRole("button", { name: en.chat.correction.notAMistake });
    await user.click(first);
    await user.click(other);
    // The server took c1 first (leaving c2), then c2 (leaving none); the
    // answers come back the other way round.
    answers.c2.resolve({ data: { corrections: [] } });
    await wait(0);
    answers.c1.resolve({ data: { corrections: [{ id: "c2", original: "du pain", corrected: "de pain", reason: "Made up." }] } });
    await wait(0);
    expect(log().querySelector("del")).toBeNull();
    expect(log().querySelector(".underline-wavy")).toBeNull();
    expect(within(log()).queryByText(/corrections?$/)).toBeNull();
    expect(within(log()).queryByRole("button", { name: en.chat.correction.notAMistake })).toBeNull();
  });

  it("starting a Not a mistake leaves another error line alone", async () => {
    const user = setup();
    api.getConversation.mockResolvedValueOnce(corrected());
    api.sendChatMessage.mockRejectedValueOnce(new Error("offline"));
    renderPage();
    await within(log()).findByText("parfait");
    await user.type(field(), "Encore{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(en.assistant.errors.sendFailed);
    await user.click(within(log()).getByRole("button", { name: en.chat.correction.notAMistake }));
    expect(screen.getByRole("alert")).toHaveTextContent(en.assistant.errors.sendFailed);
  });

  it("a failed Not a mistake keeps the correction and says so", async () => {
    const user = setup();
    api.getConversation.mockResolvedValueOnce(corrected());
    api.dismissCorrection.mockRejectedValueOnce(new Error("offline"));
    renderPage();
    await within(log()).findByText("parfait");
    await user.click(within(log()).getByRole("button", { name: en.chat.correction.notAMistake }));
    expect(await screen.findByRole("alert")).toHaveTextContent(en.assistant.errors.dismissFailed);
    expect(struck()).not.toBeNull();
    expect(within(log()).getByText("1 correction")).toBeInTheDocument();
    expect(within(log()).getByRole("button", { name: en.chat.correction.notAMistake })).toBeEnabled();
  });
});
