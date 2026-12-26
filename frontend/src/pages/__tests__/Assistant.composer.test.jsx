import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import en from "../../locales/en.json";
import { ROLEPLAY_SCENARIOS_EN, PROMPT_TEMPLATES_EN } from "../assistant/content";

/*
 * What the composer holds (the draft, a picture, an "@" being typed) while
 * the learner moves between chats, and what the page asks for as it opens.
 * The API and the microphone are stand-ins; the chats are Camille's.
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
  getSendState: vi.fn(),
}));
const memory = vi.hoisted(() => ({
  deleteMemoryNote: vi.fn(),
  getMemoryCount: vi.fn(),
  listMemoryNotes: vi.fn(),
}));
const auth = vi.hoisted(() => ({ user: null }));

vi.mock("../../api/assistant", () => api);
vi.mock("../../api/memory", () => memory);
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../../hooks/useVoiceRecorder", () => ({
  default: () => ({ isRecording: false, startRecording: vi.fn(), stopRecording: vi.fn() }),
}));

import Assistant from "../Assistant";

const THREADS = {
  3: [{ id: 31, role: "user", content: "Ce week-end, je vais au marché." }],
  2: [{ id: 21, role: "user", content: "Un café, s'il vous plaît." }],
};

const renderPage = (entry = "/assistant") =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Assistant />
    </MemoryRouter>,
  );
const field = () => screen.getByRole("textbox", { name: en.assistant.composer.fieldLabel });
const log = () => screen.getByRole("log", { name: en.assistant.title });
const button = (name) => screen.getByRole("button", { name });
const inThread = (text) => within(log()).findByText(text);
const newChat = () =>
  within(screen.getByRole("navigation", { name: en.assistant.recentSessions })).getByRole("button", { name: en.assistant.newChat });

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  URL.createObjectURL = vi.fn(() => "blob:preview");
  URL.revokeObjectURL = vi.fn();
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  auth.user = { username: "camille", mode: "general", target_language: "fr" };
  memory.getMemoryCount.mockResolvedValue(0);
  api.getConversations.mockResolvedValue({
    data: { results: [{ id: 3, title: "Le week-end", message_count: 2 }, { id: 2, title: "Au café", message_count: 2 }] },
  });
  api.getConversation.mockImplementation(async (id) => ({ data: { id, messages: structuredClone(THREADS[id]) } }));
  api.sendChatMessage.mockResolvedValue({ data: { reply: "Voilà.", conversation_id: 3, blocks: [] } });
});

describe("Assistant: as the page opens", () => {
  it("asks for the count of notes, the list of chats, then the newest chat", async () => {
    renderPage();
    await inThread("Ce week-end, je vais au marché.");
    const [notes] = memory.getMemoryCount.mock.invocationCallOrder;
    const [list] = api.getConversations.mock.invocationCallOrder;
    const [thread] = api.getConversation.mock.invocationCallOrder;
    expect([notes, list, thread]).toEqual([notes, list, thread].toSorted((a, b) => a - b));
    expect(memory.getMemoryCount).toHaveBeenCalledTimes(1);
    expect(api.getConversation.mock.calls).toEqual([[3]]);
  });

  it("a learner of English gets the English scenes and starters", async () => {
    auth.user = { username: "lea", mode: "general", target_language: "en" };
    api.getConversations.mockResolvedValue({ data: { results: [] } });
    const page = renderPage();
    for (const starter of PROMPT_TEMPLATES_EN.conversation) expect(button(starter)).toBeInTheDocument();
    page.unmount();
    renderPage("/assistant?mode=roleplay");
    const deli = ROLEPLAY_SCENARIOS_EN.find((s) => s.value === "roleplay_deli");
    expect(screen.getByRole("heading", { level: 1, name: deli.label })).toBeInTheDocument();
    expect(field()).toHaveAttribute("placeholder", deli.placeholder);
    expect(button(deli.starters[0])).toBeInTheDocument();
  });
});

describe("Assistant: the draft and the picture", () => {
  async function draftWithPicture() {
    const user = userEvent.setup();
    const { container } = renderPage();
    await inThread("Ce week-end, je vais au marché.");
    await user.upload(container.querySelector('input[type="file"]'), new File(["img"], "boulangerie.png", { type: "image/png" }));
    await user.type(field(), "Et ceci ?");
    return user;
  }

  it("both stay when another chat is opened", async () => {
    const user = await draftWithPicture();
    await user.click(button("Au café"));
    await inThread("Un café, s'il vous plaît.");
    expect(field()).toHaveValue("Et ceci ?");
    expect(screen.getByText("boulangerie.png")).toBeInTheDocument();
  });

  it("a new chat keeps the draft and takes the picture off", async () => {
    const user = await draftWithPicture();
    await user.click(newChat());
    expect(field()).toHaveValue("Et ceci ?");
    expect(screen.queryByText("boulangerie.png")).toBeNull();
    // The same picture can be chosen again: a browser tells of a change only.
    expect(document.querySelector('input[type="file"]').value).toBe("");
  });

  it("a starter takes the place of the draft", async () => {
    const user = await draftWithPicture();
    await user.click(newChat());
    const starter = within(log()).getAllByRole("button")[0];
    await user.click(starter);
    expect(field()).toHaveValue(starter.textContent);
  });

  it("the field, the picture and the microphone wait while a reply is on its way", async () => {
    const user = userEvent.setup();
    let answer;
    api.sendChatMessage.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    renderPage();
    await inThread("Ce week-end, je vais au marché.");
    await user.type(field(), "Bonjour{Enter}");
    const { image, voice, send } = en.assistant.composer;
    expect(within(log()).getByText(en.assistant.thinking)).toBeInTheDocument();
    for (const el of [field(), button(image), button(voice), button(send)]) expect(el).toBeDisabled();
    await act(async () => answer({ data: { reply: "Voilà.", conversation_id: 3, blocks: [] } }));
    expect(within(log()).queryByText(en.assistant.thinking)).toBeNull();
    for (const el of [field(), button(image), button(voice)]) expect(el).toBeEnabled();
  });

  it("a chat that would not open says so, and the one shown stays", async () => {
    const user = userEvent.setup();
    renderPage();
    await inThread("Ce week-end, je vais au marché.");
    api.getConversation.mockRejectedValueOnce(new Error("offline"));
    await user.click(button("Au café"));
    expect(await screen.findByRole("alert")).toHaveTextContent(en.assistant.errors.loadConversation);
    await user.type(field(), "Bonjour{Enter}");
    expect(api.sendChatMessage).toHaveBeenCalledWith("Bonjour", "conversation", 3);
  });
});

describe("Assistant: an @ being typed", () => {
  const options = () => screen.queryAllByRole("option").map((o) => [o.id.split("-").at(-1), o.getAttribute("aria-selected")]);

  it("the arrows go round, Tab takes the choice, in the middle of a text", async () => {
    const user = userEvent.setup();
    renderPage();
    await inThread("Ce week-end, je vais au marché.");
    await user.type(field(), "dis @c");
    expect(options()).toEqual([["correct", "true"], ["conjugate", "false"], ["culture", "false"]]);
    await user.keyboard("{ArrowDown}");
    expect(options()[1]).toEqual(["conjugate", "true"]);
    await user.keyboard("{ArrowUp}{ArrowUp}");
    expect(options()[2]).toEqual(["culture", "true"]);
    await user.keyboard("{Tab}");
    expect(field()).toHaveValue("dis @culture ");
    expect(options()).toEqual([]);
    expect(field()).toHaveFocus();
    // The message as it will read.
    expect(screen.getByText(en.assistant.composer.preview).parentElement).toHaveTextContent("dis @culture");
  });

  it("Escape shuts the list, and Enter then sends what was typed", async () => {
    const user = userEvent.setup();
    renderPage();
    await inThread("Ce week-end, je vais au marché.");
    await user.type(field(), "@gram");
    await user.keyboard("{Escape}");
    expect(options()).toEqual([]);
    await user.keyboard("{Enter}");
    expect(api.sendChatMessage).toHaveBeenCalledWith("@gram", "conversation", 3);
  });

  it("a click on an agent takes it", async () => {
    const user = userEvent.setup();
    renderPage();
    await inThread("Ce week-end, je vais au marché.");
    await user.type(field(), "@");
    await user.click(screen.getByRole("option", { name: /@vocab/ }));
    expect(field()).toHaveValue("@vocab ");
  });
});
