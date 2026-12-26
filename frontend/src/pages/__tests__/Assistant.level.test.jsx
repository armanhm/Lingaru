import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";

/*
 * The level button in the Assistant's bar (#127): the level the tutor speaks
 * at, simpler or harder for the chat that is open, and what of it goes with
 * the next message. The API and the microphone are stand-ins.
 */

const api = vi.hoisted(() => ({
  sendChatMessage: vi.fn(),
  getAutomaticLevel: vi.fn(),
  getConversations: vi.fn(),
  getConversation: vi.fn(),
  sendImageQuery: vi.fn(),
  sendVoiceChat: vi.fn(),
  getMessageCorrections: vi.fn(),
  dismissCorrection: vi.fn(),
  getSendState: vi.fn(),
}));
const auth = vi.hoisted(() => ({ user: null }));

vi.mock("../../api/assistant", () => api);
vi.mock("../../api/memory", () => ({
  deleteMemoryNote: vi.fn(),
  getMemoryCount: vi.fn(() => Promise.resolve(0)),
  listMemoryNotes: vi.fn(() => Promise.resolve({ data: [] })),
}));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../../hooks/useVoiceRecorder", async () => {
  const { useState } = await import("react");
  return {
    default: function useVoiceRecorder() {
      const [isRecording, setRecording] = useState(false);
      return {
        isRecording,
        startRecording: async () => setRecording(true),
        stopRecording: async () => {
          setRecording(false);
          return new Blob(["voice"], { type: "audio/webm" });
        },
      };
    },
  };
});

import Assistant from "../Assistant";

const DOWN = { response: { status: 503, data: {} } };
// Chat 3 is automatic, chat 2 keeps a choice, chat 9 is an agent's.
const CHATS = {
  3: { title: "Le week-end", context: null, level: "", said: "Je vais au marché." },
  2: { title: "Au café", context: null, level: "C1", said: "Un café, s'il vous plaît." },
  9: { title: "Les verbes", context: "agent:tuteur", level: "", said: "Je veux des verbes." },
};

const field = () => screen.getByRole("textbox", { name: en.assistant.composer.fieldLabel });
const log = () => screen.getByRole("log", { name: en.assistant.title });
const button = (name) => screen.getByRole("button", { name });
const levelButton = (level) => screen.findByRole("button", { name: `Level ${level}, change` });
const noLevelButton = () => expect(screen.queryByRole("button", { name: /^Level / })).toBeNull();
const panel = () => screen.getByRole("dialog");
const press = (user, name) => user.click(within(panel()).getByRole("button", { name }));
const send = (user, text) => user.type(field(), `${text}{Enter}`);
const answer = (level, id = 3) => ({ data: { reply: "Très bien.", conversation_id: id, blocks: [], level } });

async function open(id) {
  return within(log()).findByText(CHATS[id].said);
}

function renderPage(path = "/assistant") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Assistant />
    </MemoryRouter>,
  );
}

// The page with chat 3 open and its level panel too.
async function withPanel(user) {
  const page = renderPage();
  await open(3);
  await user.click(await levelButton("B1"));
  return page;
}

async function closePanel(user) {
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).toBeNull();
}

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  URL.createObjectURL = vi.fn(() => "blob:preview");
  URL.revokeObjectURL = vi.fn();
});

beforeEach(async () => {
  await i18n.changeLanguage("en");
  vi.resetAllMocks();
  localStorage.clear();
  auth.user = { username: "camille", mode: "general", target_language: "fr" };
  api.getAutomaticLevel.mockResolvedValue({ data: { automatic: "B1" } });
  api.getConversations.mockResolvedValue({
    data: { results: Object.entries(CHATS).map(([id, c]) => ({ id: Number(id), title: c.title, context: c.context, message_count: 1 })).sort((a, b) => (a.id === 3 ? -1 : b.id === 3 ? 1 : 0)) },
  });
  api.getConversation.mockImplementation(async (id) => ({
    data: { id, context: CHATS[id].context, level: CHATS[id].level, messages: [{ id: id * 10, role: "user", content: CHATS[id].said }] },
  }));
  api.sendChatMessage.mockResolvedValue(answer(""));
});

describe("the level button and its panel", () => {
  it("names the level, on a phone the level alone, and opens the panel", async () => {
    const user = userEvent.setup();
    renderPage();
    await open(3);
    const trigger = await levelButton("B1");
    // The whole label from 768 px up: before that the bar has no room for it.
    expect(within(trigger).getByText("B1")).toHaveClass("md:hidden");
    expect(within(trigger).getByText("Level B1")).toHaveClass("hidden", "md:inline");
    expect(trigger).toHaveClass("min-h-11", "min-w-11", "glass-control");
    await user.click(trigger);
    expect(panel()).toHaveAccessibleName("Claire speaks at B1");
    expect(panel()).toHaveAccessibleDescription("Follows your daily sessions");
    expect(panel()).toHaveTextContent("It counts from your next message.");
    expect(within(panel()).queryByRole("button", { name: "Back to automatic" })).toBeNull();
    // As the notes' popover: focus in, Escape and a press beside it out, focus back.
    expect(panel()).toHaveFocus();
    await closePanel(user);
    expect(trigger).toHaveFocus();
    await user.click(trigger);
    await user.click(panel().parentElement.querySelector("[data-level-beside]"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it("speaks French in a French interface", async () => {
    const user = userEvent.setup();
    await i18n.changeLanguage("fr");
    renderPage();
    const trigger = await screen.findByRole("button", { name: "Niveau B1, changer" });
    expect(trigger).toHaveTextContent("Niveau B1");
    await user.click(trigger);
    expect(panel()).toHaveAccessibleName("Claire parle au niveau B1");
    expect(panel()).toHaveTextContent("Suit tes séances du jour");
    expect(panel()).toHaveTextContent("Cela compte dès ton prochain message.");
    await press(user, "Plus difficile");
    expect(panel()).toHaveTextContent("Ton choix pour cette conversation");
    await press(user, "Plus simple");
    await press(user, "Revenir à l'automatique");
    expect(panel()).toHaveTextContent("Suit tes séances du jour");
  });

  it("one press is one level, the panel stays and reads the new level out", async () => {
    const user = userEvent.setup();
    await withPanel(user);
    const status = within(panel()).getByRole("status");
    await press(user, "Simpler");
    expect(status).toHaveTextContent("Claire speaks at A2");
    expect(status).toHaveTextContent("Your choice for this chat");
    expect(within(panel()).getByRole("button", { name: "Simpler" })).toHaveFocus();
    // The line that had the focus goes: the focus stays in the panel.
    await press(user, "Back to automatic");
    expect(status).toHaveTextContent("Claire speaks at B1");
    expect(status).toHaveTextContent("Follows your daily sessions");
    expect(within(panel()).queryByRole("button", { name: "Back to automatic" })).toBeNull();
    expect(panel()).toHaveFocus();
  });

  it.each([
    ["Simpler", "A2", "A1"],
    ["Harder", "C1", "C2"],
  ])("%s is off at the last level: no jump, and the focus stays", async (name, automatic, last) => {
    const user = userEvent.setup();
    api.getAutomaticLevel.mockResolvedValue({ data: { automatic } });
    renderPage();
    await user.click(await levelButton(automatic));
    const step = within(panel()).getByRole("button", { name });
    expect(step).not.toHaveAttribute("aria-disabled");
    await user.click(step);
    expect(panel()).toHaveAccessibleName(`Claire speaks at ${last}`);
    expect(step).toHaveAttribute("aria-disabled", "true");
    expect(step).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(panel()).toHaveAccessibleName(`Claire speaks at ${last}`);
    expect(step).toHaveFocus();
  });

  it("stands in place of a scene's fixed level, which learners of English keep", async () => {
    const { unmount } = renderPage("/assistant?mode=roleplay&scenario=roleplay_job_interview");
    await levelButton("B1");
    const bar = () => screen.getByRole("heading", { level: 1 }).parentElement;
    expect(bar().children).toHaveLength(1);
    unmount();

    api.getAutomaticLevel.mockClear();
    auth.user = { username: "lea", mode: "general", target_language: "en" };
    renderPage("/assistant?mode=roleplay&scenario=roleplay_deli");
    await open(3);
    expect(bar().children).toHaveLength(2);
    expect(bar().lastChild).toHaveTextContent(/^[ABC][12]/);
    noLevelButton();
    expect(api.getAutomaticLevel).not.toHaveBeenCalled();
  });

  it("is not there when the level cannot be read, and the chat works", async () => {
    const user = userEvent.setup();
    api.getAutomaticLevel.mockRejectedValue(DOWN);
    renderPage();
    await open(3);
    noLevelButton();
    await send(user, "Bonjour");
    expect(await within(log()).findByText("Très bien.")).toBeInTheDocument();
    expect(api.sendChatMessage).toHaveBeenCalledWith("Bonjour", "conversation", 3);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("is not there in an agent's chat, where the server takes no choice", async () => {
    const user = userEvent.setup();
    renderPage();
    await open(3);
    await levelButton("B1");
    await user.click(button("Les verbes"));
    await open(9);
    noLevelButton();
    await user.click(button("Au café"));
    await open(2);
    await levelButton("C1");
  });
});

describe("the choice and the next message", () => {
  it("goes with the next message and with no other once it is answered", async () => {
    const user = userEvent.setup();
    await withPanel(user);
    await press(user, "Simpler");
    await closePanel(user);
    api.sendChatMessage.mockResolvedValue(answer("A2"));
    await send(user, "Bonjour");
    await within(log()).findByText("Très bien.");
    expect(api.sendChatMessage).toHaveBeenLastCalledWith("Bonjour", "conversation", 3, null, { level: "A2" });
    await send(user, "Merci");
    await waitFor(() => expect(api.sendChatMessage).toHaveBeenCalledTimes(2));
    expect(api.sendChatMessage).toHaveBeenLastCalledWith("Merci", "conversation", 3);
    // Back to automatic is news too: an empty level.
    await user.click(await levelButton("A2"));
    await press(user, "Back to automatic");
    await closePanel(user);
    api.sendChatMessage.mockResolvedValue(answer(""));
    await send(user, "@vocab la clé");
    expect(api.sendChatMessage).toHaveBeenLastCalledWith("@vocab la clé", "conversation", 3, null, { mention: "vocab", level: "" });
    await levelButton("B1");
    await waitFor(() => expect(within(log()).getAllByText("Très bien.")).toHaveLength(3));
    await send(user, "Salut");
    expect(api.sendChatMessage).toHaveBeenLastCalledWith("Salut", "conversation", 3);
  });

  it("goes with a picture and with a recording", async () => {
    const user = userEvent.setup();
    const file = new File(["img"], "a.png", { type: "image/png" });
    api.sendImageQuery.mockResolvedValue({ data: { ai_response: "Une clé.", conversation_id: 3, level: "B2" } });
    api.sendVoiceChat.mockResolvedValue({ data: { transcription: "Oui.", ai_response_text: "Bon.", conversation_id: 3, level: "C1" } });
    const { container } = await withPanel(user);
    await press(user, "Harder");
    await closePanel(user);
    await user.upload(container.querySelector('input[type="file"]'), file);
    await user.click(button(en.assistant.composer.send));
    await within(log()).findByText("Une clé.");
    expect(api.sendImageQuery).toHaveBeenLastCalledWith(file, "", 3, "conversation", { level: "B2" });
    await user.upload(container.querySelector('input[type="file"]'), file);
    await user.click(button(en.assistant.composer.send));
    await waitFor(() => expect(api.sendImageQuery).toHaveBeenCalledTimes(2));
    expect(api.sendImageQuery).toHaveBeenLastCalledWith(file, "", 3, "conversation");

    await user.click(await levelButton("B2"));
    await press(user, "Harder");
    await closePanel(user);
    for (const extra of [[{ level: "C1" }], []]) {
      await user.click(button(en.assistant.composer.voice));
      await user.click(await screen.findByRole("button", { name: en.assistant.composer.stopRecording }));
      await waitFor(() => expect(api.sendVoiceChat).toHaveBeenLastCalledWith(expect.any(Blob), 3, "conversation", ...extra));
      await screen.findByRole("button", { name: en.assistant.composer.voice });
    }
  });

  it("is kept by a send that fails, and sent again", async () => {
    const user = userEvent.setup();
    await withPanel(user);
    await press(user, "Harder");
    await closePanel(user);
    api.sendChatMessage.mockRejectedValueOnce(DOWN);
    await send(user, "Bonjour");
    await screen.findByRole("alert");
    await levelButton("B2");
    expect(field()).toHaveValue("Bonjour");
    api.sendChatMessage.mockResolvedValue(answer("B2"));
    await send(user, "");
    await within(log()).findByText("Très bien.");
    expect(api.sendChatMessage).toHaveBeenCalledTimes(2);
    expect(api.sendChatMessage).toHaveBeenLastCalledWith("Bonjour", "conversation", 3, null, { level: "B2" });
  });

  it("is settled only by an answer that carries it", async () => {
    const user = userEvent.setup();
    let reply;
    api.sendChatMessage.mockReturnValueOnce(new Promise((resolve) => { reply = resolve; }));
    await withPanel(user);
    await press(user, "Simpler");
    await closePanel(user);
    await send(user, "Bonjour");
    // Pressed while the answer is on its way: that answer has the choice before.
    await user.click(await levelButton("A2"));
    await press(user, "Simpler");
    await act(async () => reply(answer("A2")));
    expect(panel()).toHaveAccessibleName("Claire speaks at A1");
    await closePanel(user);
    api.sendChatMessage.mockResolvedValue(answer("A1"));
    await send(user, "Merci");
    expect(api.sendChatMessage).toHaveBeenLastCalledWith("Merci", "conversation", 3, null, { level: "A1" });
    await levelButton("A1");
  });

  it("belongs to its chat: another shows its own, a new one the automatic level", async () => {
    const user = userEvent.setup();
    await withPanel(user);
    await press(user, "Simpler");
    await closePanel(user);
    await user.click(button("Au café"));
    await open(2);
    await user.click(await levelButton("C1"));
    expect(panel()).toHaveTextContent("Your choice for this chat");
    await closePanel(user);
    await send(user, "Merci");
    expect(api.sendChatMessage).toHaveBeenLastCalledWith("Merci", "conversation", 2);
    await user.click(screen.getAllByRole("button", { name: en.assistant.newChat })[0]);
    await levelButton("B1");
    await send(user, "Salut");
    await waitFor(() => expect(api.sendChatMessage).toHaveBeenLastCalledWith("Salut", "conversation", null));
  });

  it("is not lost when the chat shown is read anew", async () => {
    const user = userEvent.setup();
    let reply;
    api.sendChatMessage.mockReturnValueOnce(new Promise((resolve) => { reply = resolve; }));
    renderPage();
    await open(3);
    await send(user, "Bonjour");
    await user.click(button("Au café"));
    await open(2);
    await user.click(button("Le week-end"));
    await open(3);
    await user.click(await levelButton("B1"));
    await press(user, "Harder");
    const reads = api.getConversation.mock.calls.length;
    await act(async () => reply(answer("")));
    await waitFor(() => expect(api.getConversation.mock.calls.length).toBeGreaterThan(reads));
    expect(panel()).toHaveAccessibleName("Claire speaks at B2");
  });

  it("is kept when pressed while the page opens its first chat", async () => {
    const user = userEvent.setup();
    let show;
    api.getConversation.mockReturnValueOnce(new Promise((resolve) => { show = resolve; }));
    renderPage();
    await user.click(await levelButton("B1"));
    await press(user, "Simpler");
    await act(async () => show({ data: { id: 3, context: null, level: "", messages: [{ id: 30, role: "user", content: CHATS[3].said }] } }));
    expect(panel()).toHaveAccessibleName("Claire speaks at A2");
    await closePanel(user);
    await open(3);
    await send(user, "Bonjour");
    expect(api.sendChatMessage).toHaveBeenLastCalledWith("Bonjour", "conversation", 3, null, { level: "A2" });
  });

  it("is not settled by the chat read before the answer was stored", async () => {
    const user = userEvent.setup();
    let reply;
    api.sendChatMessage.mockReturnValueOnce(new Promise((resolve) => { reply = resolve; }));
    await withPanel(user);
    await press(user, "Simpler");
    await closePanel(user);
    await send(user, "Bonjour");
    await user.click(await levelButton("A2"));
    await press(user, "Back to automatic");
    await closePanel(user);
    const reads = api.getConversation.mock.calls.length;
    await user.click(button("Le week-end"));
    await waitFor(() => expect(api.getConversation.mock.calls.length).toBe(reads + 1));
    api.getConversation.mockResolvedValue({ data: { id: 3, context: null, level: "A2", messages: [{ id: 30, role: "user", content: CHATS[3].said }] } });
    await act(async () => reply(answer("A2")));
    await waitFor(() => expect(api.getConversation.mock.calls.length).toBe(reads + 2));
    await levelButton("B1");
    await send(user, "Merci");
    expect(api.sendChatMessage).toHaveBeenLastCalledWith("Merci", "conversation", 3, null, { level: "" });
  });

  it("comes back with a send that fails after the learner left the chat and returned", async () => {
    const user = userEvent.setup();
    let fail;
    api.sendChatMessage.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    await withPanel(user);
    await press(user, "Simpler");
    await closePanel(user);
    await send(user, "Bonjour");
    await user.click(button("Au café"));
    await open(2);
    await user.click(button("Le week-end"));
    await open(3);
    await levelButton("A2");
    await act(async () => fail(DOWN));
    await levelButton("A2");
    await send(user, "");
    expect(api.sendChatMessage).toHaveBeenLastCalledWith("Bonjour", "conversation", 3, null, { level: "A2" });
  });

  it("waits in its chat while the learner looks at another", async () => {
    const user = userEvent.setup();
    await withPanel(user);
    await press(user, "Simpler");
    await closePanel(user);
    await user.click(button("Au café"));
    await open(2);
    await levelButton("C1");
    await user.click(button("Le week-end"));
    await open(3);
    await levelButton("A2");
    api.sendChatMessage.mockResolvedValue(answer("A2"));
    await send(user, "Bonjour");
    expect(api.sendChatMessage).toHaveBeenLastCalledWith("Bonjour", "conversation", 3, null, { level: "A2" });
  });

  it("is settled by an answer that comes while another chat is shown", async () => {
    const user = userEvent.setup();
    let reply;
    api.sendChatMessage.mockReturnValueOnce(new Promise((resolve) => { reply = resolve; }));
    await withPanel(user);
    await press(user, "Simpler");
    await closePanel(user);
    await send(user, "Bonjour");
    await user.click(button("Au café"));
    await open(2);
    await act(async () => reply(answer("A2")));
    await levelButton("C1");
    api.getConversation.mockResolvedValue({ data: { id: 3, context: null, level: "A2", messages: [{ id: 30, role: "user", content: CHATS[3].said }] } });
    await user.click(button("Le week-end"));
    await open(3);
    await levelButton("A2");
    await send(user, "Merci");
    expect(api.sendChatMessage).toHaveBeenLastCalledWith("Merci", "conversation", 3);
  });

  it("goes with the first message of a new chat, and stays with it", async () => {
    const user = userEvent.setup();
    renderPage();
    await open(3);
    await user.click(screen.getAllByRole("button", { name: en.assistant.newChat })[0]);
    await user.click(await levelButton("B1"));
    await press(user, "Simpler");
    await closePanel(user);
    let reply;
    api.sendChatMessage.mockReturnValueOnce(new Promise((resolve) => { reply = resolve; }));
    await send(user, "Salut");
    expect(api.sendChatMessage).toHaveBeenLastCalledWith("Salut", "conversation", null, null, { level: "A2" });
    // Pressed while the first answer is on its way: it waits in the chat that answer names.
    await user.click(await levelButton("A2"));
    await press(user, "Simpler");
    await closePanel(user);
    await act(async () => reply(answer("A2", 12)));
    await levelButton("A1");
    await send(user, "Merci");
    expect(api.sendChatMessage).toHaveBeenLastCalledWith("Merci", "conversation", 12, null, { level: "A1" });
    await user.click(screen.getAllByRole("button", { name: en.assistant.newChat })[0]);
    await levelButton("B1");
  });

  it.each([
    ["Harder", "C2"],
    ["Simpler", "B2"],
  ])("%s, pressed while the page opens its first chat, is a step from that chat's level", async (name, level) => {
    const user = userEvent.setup();
    let show;
    api.getConversation.mockReturnValueOnce(new Promise((resolve) => { show = resolve; }));
    renderPage();
    await user.click(await levelButton("B1"));
    await press(user, name);
    await act(async () => show({ data: { id: 3, context: null, level: "C1", messages: [{ id: 30, role: "user", content: CHATS[3].said }] } }));
    expect(panel()).toHaveAccessibleName(`Claire speaks at ${level}`);
  });

  it("comes back when the send fails while its chat is being opened again", async () => {
    const user = userEvent.setup();
    let fail;
    let show;
    api.sendChatMessage.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    await withPanel(user);
    await press(user, "Simpler");
    await closePanel(user);
    await send(user, "Bonjour");
    await user.click(button("Au café"));
    await open(2);
    api.getConversation.mockReturnValueOnce(new Promise((resolve) => { show = resolve; }));
    await user.click(button("Le week-end"));
    await act(async () => fail(DOWN));
    await act(async () => show({ data: { id: 3, context: null, level: "", messages: [{ id: 30, role: "user", content: CHATS[3].said }] } }));
    await levelButton("A2");
    await send(user, "");
    expect(api.sendChatMessage).toHaveBeenLastCalledWith("Bonjour", "conversation", 3, null, { level: "A2" });
  });

  it.each([3, null])("comes back with the words of a failed send when the page opens again (chat %s)", async (chat) => {
    const user = userEvent.setup();
    localStorage.setItem("access_token", `x.${btoa(JSON.stringify({ user_id: 7 }))}.x`);
    if (chat == null) api.getConversations.mockResolvedValue({ data: { results: [] } });
    const { unmount } = renderPage();
    if (chat) await open(chat);
    await user.click(await levelButton("B1"));
    await press(user, "Simpler");
    await closePanel(user);
    api.sendChatMessage.mockRejectedValueOnce(DOWN);
    await send(user, "Bonjour");
    await screen.findByRole("alert");
    unmount();
    renderPage();
    await waitFor(() => expect(field()).toHaveValue("Bonjour"));
    await levelButton("A2");
    if (chat) await open(chat);
    await send(user, "");
    expect(api.sendChatMessage).toHaveBeenLastCalledWith("Bonjour", "conversation", chat, null, { level: "A2" });
  });
});
