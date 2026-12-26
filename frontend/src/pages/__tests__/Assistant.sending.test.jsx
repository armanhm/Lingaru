import { StrictMode, useEffect } from "react";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";

/*
 * Which chat a message goes to, and what is left when its reply fails: the
 * bubble goes, the words are back in the field, and a prompt handed over by a
 * link starts a chat of its own, once. The API and the microphone are
 * stand-ins.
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

vi.mock("../../api/assistant", () => api);
vi.mock("../../api/memory", () => ({
  deleteMemoryNote: vi.fn(),
  getMemoryCount: vi.fn(() => Promise.resolve(0)),
  listMemoryNotes: vi.fn(() => Promise.resolve({ data: [] })),
}));
vi.mock("../../contexts/AuthContext", () => ({
  useAuth: () => ({ user: { username: "camille", mode: "general", target_language: "fr" } }),
}));
// How long the recorder takes to hand its recording over once it is stopped.
const mic = vi.hoisted(() => ({ ready: null }));
vi.mock("../../hooks/useVoiceRecorder", async () => {
  const { useState } = await import("react");
  return {
    default: function useVoiceRecorder() {
      const [isRecording, setRecording] = useState(false);
      return {
        isRecording,
        startRecording: async () => setRecording(true),
        stopRecording: async () => {
          await mic.ready;
          setRecording(false);
          return new Blob(["voice"], { type: "audio/webm" });
        },
      };
    },
  };
});

import { dropAllUnsent, nameSend } from "../../lib/unsentChat";
import Assistant from "../Assistant";

const THREADS = {
  3: [
    { id: 31, role: "user", content: "Ce week-end, je vais au marché." },
    { id: 32, role: "assistant", content: "Super plan !" },
  ],
  2: [
    { id: 21, role: "user", content: "Un café, s'il vous plaît." },
    { id: 22, role: "assistant", content: "Tout de suite !" },
  ],
};
const chat = (id, title, more) => ({ id, title, context: null, message_count: 2, ...more });
const DOWN = { response: { status: 503, data: { detail: "AI service is temporarily unavailable." } } };
const PROMPT = "Explique-moi le mot emprunter.";
const ASK = `/assistant?mode=grammar_explanation&prompt=${encodeURIComponent(PROMPT)}`;

let place;
function Place() {
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    place = { ...location, navigate };
  }, [location, navigate]);
  return null;
}

function renderPage({ entry = "/assistant", strict = false } = {}) {
  const page = (
    <MemoryRouter initialEntries={[entry]}>
      <Place />
      <Routes>
        <Route path="/" element={<Link to={ASK} state={{ sendPrompt: true }}>Ask the assistant</Link>} />
        <Route path="/assistant" element={<Assistant />} />
      </Routes>
    </MemoryRouter>
  );
  return render(strict ? <StrictMode>{page}</StrictMode> : page);
}

const field = () => screen.getByRole("textbox", { name: en.assistant.composer.fieldLabel });
const log = () => screen.getByRole("log", { name: en.assistant.title });
const button = (name) => screen.getByRole("button", { name });
const resumed = () => within(log()).findByText("Ce week-end, je vais au marché.");
const photo = () => new File(["img"], "boulangerie.png", { type: "image/png" });

async function attach(user, container, file = photo()) {
  await user.upload(container.querySelector('input[type="file"]'), file);
  return file;
}

let made;
let live;

// Made up, and only ever read for whose it is.
const token = (id) => `h.${btoa(JSON.stringify({ user_id: id }))}.s`;
const kept = () => JSON.parse(localStorage.getItem("lingaru:unsent-chat:7") ?? "[]");

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mic.ready = null;
  localStorage.setItem("access_token", token(7));
  api.getSendState.mockReset();
  // Every address made for a picture, and those not given back yet.
  made = 0;
  live = new Set();
  URL.createObjectURL = vi.fn(() => {
    made += 1;
    live.add(`blob:${made}`);
    return `blob:${made}`;
  });
  URL.revokeObjectURL = vi.fn((url) => live.delete(url));
  api.sendChatMessage.mockReset().mockResolvedValue({
    data: { reply: "Voilà.", conversation_id: 9, provider: "fake", blocks: [] },
  });
  api.sendImageQuery.mockReset().mockResolvedValue({ data: { ai_response: "Une boulangerie.", conversation_id: 3 } });
  api.sendVoiceChat.mockReset();
  api.getConversations.mockResolvedValue({
    data: { results: [chat(3, "Le week-end"), chat(2, "Au café")] },
  });
  api.getConversation.mockImplementation(async (id) => ({
    data: { id, messages: structuredClone(THREADS[id] || []) },
  }));
});

describe("Assistant: a reply that fails", () => {
  it("text: the words are back in the field and the bubble is gone; sent again, they show once", async () => {
    const user = userEvent.setup();
    api.sendChatMessage.mockRejectedValueOnce(DOWN);
    renderPage();
    await resumed();
    await user.type(field(), "Je prends du pain.{Enter}");
    const { unavailable, textBack } = en.assistant.errors;
    expect(await screen.findByRole("alert")).toHaveTextContent(`${unavailable} ${textBack}`);
    expect(field()).toHaveValue("Je prends du pain.");
    expect(field()).toHaveFocus();
    expect(field().selectionStart).toBe("Je prends du pain.".length);
    expect(within(log()).queryAllByText("Je prends du pain.")).toHaveLength(0);

    await user.type(field(), "{Enter}");
    expect(await within(log()).findByText("Voilà.")).toBeInTheDocument();
    expect(within(log()).getAllByText("Je prends du pain.")).toHaveLength(1);
    expect(field()).toHaveValue("");
    expect(api.sendChatMessage).toHaveBeenLastCalledWith("Je prends du pain.", "conversation", 3);
  });

  it("text: an @agent message comes back as it was typed", async () => {
    const user = userEvent.setup();
    api.sendChatMessage.mockRejectedValueOnce(new Error("Network Error"));
    renderPage();
    await resumed();
    await user.type(field(), "@grammar le subjonctif{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(en.assistant.errors.sendFailed);
    expect(field()).toHaveValue("@grammar le subjonctif");

    // Sent again, it is the same message with the same mention.
    await user.type(field(), "{Enter}");
    await waitFor(() => expect(api.sendChatMessage).toHaveBeenCalledTimes(2));
    const [first, again] = api.sendChatMessage.mock.calls;
    expect(first).toEqual(["@grammar le subjonctif", "conversation", 3, null, { mention: "grammar" }]);
    expect(again).toEqual(first);
  });

  it("picture: the question and the picture are both ready to send again", async () => {
    const user = userEvent.setup();
    api.sendImageQuery.mockRejectedValueOnce(DOWN);
    const { container } = renderPage();
    await resumed();
    const file = await attach(user, container);
    await user.type(field(), "C'est quoi ?{Enter}");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(field()).toHaveValue("C'est quoi ?");
    expect(within(log()).queryByRole("img", { name: "Uploaded" })).toBeNull();
    expect(screen.getByText("boulangerie.png")).toBeInTheDocument();

    await user.type(field(), "{Enter}");
    expect(await within(log()).findByText("Une boulangerie.")).toBeInTheDocument();
    expect(api.sendImageQuery).toHaveBeenLastCalledWith(file, "C'est quoi ?", 3, "conversation");
    expect(screen.queryByText("boulangerie.png")).toBeNull();
  });

  it("voice: what was heard is in the field, after a draft that was there", async () => {
    const user = userEvent.setup();
    api.sendVoiceChat.mockRejectedValue({
      response: { status: 503, data: { detail: "Down.", transcription: "Je voudrais du pain." } },
    });
    renderPage();
    await resumed();
    await user.type(field(), "Bonjour !");
    await user.click(button(en.assistant.composer.voice));
    await user.click(await screen.findByRole("button", { name: en.assistant.composer.stopRecording }));
    expect(await screen.findByRole("alert")).toHaveTextContent(en.assistant.errors.textBack);
    expect(field()).toHaveValue("Bonjour !\nJe voudrais du pain.");
    expect(field()).toHaveFocus();
    expect(screen.queryByRole("button", { name: en.assistant.recording.sendAgain })).toBeNull();
    expect(within(log()).queryByText(en.assistant.placeholderBubble.voice)).toBeNull();
  });

  it.each([503, 422, undefined])("voice: a recording that was not understood can be sent again (%s)", async (status) => {
    const user = userEvent.setup();
    api.sendVoiceChat.mockRejectedValueOnce(status ? { response: { status, data: {} } } : new Error("Network Error"));
    api.sendVoiceChat.mockResolvedValueOnce({
      data: { transcription: "Je voudrais du pain.", ai_response_text: "Voilà.", conversation_id: 3 },
    });
    renderPage();
    await resumed();
    await user.type(field(), "Bonjour !");
    await user.click(button(en.assistant.composer.voice));
    await user.click(await screen.findByRole("button", { name: en.assistant.composer.stopRecording }));
    expect(await screen.findByRole("alert")).toHaveTextContent(en.assistant.errors.recordingKept);
    expect(field()).toHaveValue("Bonjour !");

    await user.click(button(en.assistant.recording.sendAgain));
    expect(await within(log()).findByText("Je voudrais du pain.")).toBeInTheDocument();
    const [[first], [second]] = api.sendVoiceChat.mock.calls;
    expect(second).toBe(first);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(field()).toHaveFocus();
  });

  describe("a recording that was kept", () => {
    const { sendAgain, discard } = en.assistant.recording;
    async function recordAndFail(user) {
      api.sendVoiceChat.mockRejectedValueOnce(DOWN);
      await user.click(button(en.assistant.composer.voice));
      await user.click(await screen.findByRole("button", { name: en.assistant.composer.stopRecording }));
      await screen.findByRole("button", { name: sendAgain });
    }
    const sendText = async (user, chatId) => {
      api.sendChatMessage.mockResolvedValueOnce({ data: { reply: "Voilà.", conversation_id: chatId, blocks: [] } });
      await user.type(field(), "Bonjour{Enter}");
      await within(log()).findByText("Voilà.");
    };

    it("stays while texts are sent, and goes once it is sent", async () => {
      const user = userEvent.setup();
      renderPage();
      await resumed();
      await recordAndFail(user);
      await sendText(user, 3);
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByText(en.assistant.recording.waiting)).toBeInTheDocument();

      api.sendVoiceChat.mockResolvedValueOnce({
        data: { transcription: "Je voudrais du pain.", ai_response_text: "Bien sûr.", conversation_id: 3 },
      });
      await user.click(button(sendAgain));
      await within(log()).findByText("Je voudrais du pain.");
      const [[first], [second]] = api.sendVoiceChat.mock.calls;
      expect(second).toBe(first);
      expect(screen.queryByRole("button", { name: sendAgain })).toBeNull();
    });

    it("stays when it fails again, once", async () => {
      const user = userEvent.setup();
      renderPage();
      await resumed();
      await recordAndFail(user);
      api.sendVoiceChat.mockRejectedValueOnce(DOWN);
      await user.click(button(sendAgain));
      await screen.findByRole("alert");
      expect(screen.getAllByRole("button", { name: sendAgain })).toHaveLength(1);
    });

    it("goes when the learner discards it, and the field has the focus", async () => {
      const user = userEvent.setup();
      renderPage();
      await resumed();
      await recordAndFail(user);
      await user.click(button(discard));
      expect(screen.queryByRole("button", { name: sendAgain })).toBeNull();
      expect(field()).toHaveFocus();
      expect(api.sendVoiceChat).toHaveBeenCalledTimes(1);
    });

    it("is there again when its chat is opened again", async () => {
      const user = userEvent.setup();
      renderPage();
      await resumed();
      await recordAndFail(user);
      await user.click(button("Au café"));
      await within(log()).findByText("Tout de suite !");
      expect(screen.queryByRole("button", { name: sendAgain })).toBeNull();
      await user.click(button("Le week-end"));
      expect(await screen.findByRole("button", { name: sendAgain })).toBeInTheDocument();
    });

    it("of a new chat stays in it once a text has begun it", async () => {
      const user = userEvent.setup();
      api.getConversations.mockResolvedValue({ data: { results: [] } });
      renderPage();
      await recordAndFail(user);
      await sendText(user, 9);
      api.sendVoiceChat.mockRejectedValueOnce(DOWN);
      await user.click(button(sendAgain));
      expect(api.sendVoiceChat.mock.calls[1][1]).toBe(9);
    });

    it("stopped while a text is on its way, waits for its turn", async () => {
      const user = userEvent.setup();
      let answer;
      api.sendChatMessage.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
      renderPage();
      await resumed();
      await user.type(field(), "Bonjour");
      await user.click(button(en.assistant.composer.voice));
      await screen.findByRole("button", { name: en.assistant.composer.stopRecording });
      await user.click(button(en.assistant.composer.send));
      await user.click(button(en.assistant.composer.stopRecording));
      expect(await screen.findByRole("button", { name: sendAgain })).toBeDisabled();
      expect(api.sendVoiceChat).not.toHaveBeenCalled();
      await act(async () => answer({ data: { reply: "Voilà.", conversation_id: 3, blocks: [] } }));
      expect(button(sendAgain)).toBeEnabled();
    });
  });

  it("voice: a recording for one chat is not offered in another", async () => {
    const user = userEvent.setup();
    let fail;
    api.sendVoiceChat.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    renderPage();
    await resumed();
    await user.click(button(en.assistant.composer.voice));
    await user.click(await screen.findByRole("button", { name: en.assistant.composer.stopRecording }));
    await user.click(button("Au café"));
    await within(log()).findByText("Tout de suite !");
    await act(async () => fail(DOWN));
    const { unavailable, recordingElsewhere } = en.assistant.errors;
    expect(screen.getByRole("alert")).toHaveTextContent(`${unavailable} ${recordingElsewhere}`);
    expect(screen.queryByRole("button", { name: en.assistant.recording.sendAgain })).toBeNull();
  });

  it("picture: one that failed is not attached to another chat", async () => {
    const user = userEvent.setup();
    let fail;
    api.sendImageQuery.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    const { container } = renderPage();
    await resumed();
    await attach(user, container);
    await user.type(field(), "C'est quoi ?{Enter}");
    await user.click(button("Au café"));
    await within(log()).findByText("Tout de suite !");
    await act(async () => fail(DOWN));
    expect(field()).toHaveValue("C'est quoi ?");
    expect(screen.queryByText("boulangerie.png")).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent(en.assistant.errors.pictureGone);
  });

  it("speaks French to a learner whose app is in French", async () => {
    const user = userEvent.setup();
    await i18n.changeLanguage("fr");
    try {
      api.sendChatMessage.mockRejectedValueOnce({ response: { status: 409, data: { detail: "English" } } });
      renderPage();
      const box = screen.getByRole("textbox", { name: fr.assistant.composer.fieldLabel });
      await user.type(box, "Bonjour{Enter}");
      const { stillAnswering, textBack } = fr.assistant.errors;
      expect((await screen.findByRole("alert")).textContent).toBe(`${stillAnswering} ${textBack}`);
    } finally {
      await i18n.changeLanguage("en");
    }
  });

  it("does not take the focus from where the learner went meanwhile", async () => {
    const user = userEvent.setup();
    let fail;
    api.sendChatMessage.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    renderPage();
    await resumed();
    await user.type(field(), "Je prends du pain.{Enter}");
    const other = button("Au café");
    act(() => other.focus());
    await act(async () => fail(DOWN));
    expect(field()).toHaveValue("Je prends du pain.");
    expect(other).toHaveFocus();
  });

  it("text: the words are not lost when the learner opened another chat meanwhile", async () => {
    const user = userEvent.setup();
    let fail;
    api.sendChatMessage.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    renderPage();
    await resumed();
    await user.type(field(), "Je prends du pain.{Enter}");
    await user.click(screen.getByRole("button", { name: "Au café" }));
    await within(log()).findByText("Tout de suite !");
    fail(DOWN);
    await waitFor(() => expect(field()).toHaveValue("Je prends du pain."));
    expect(within(log()).getByText("Tout de suite !")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });
});

describe("Assistant: the scene of a picture and a voice message", () => {
  const { stopRecording, voice } = en.assistant.composer;
  const { sendAgain } = en.assistant.recording;
  const HOTEL = "/assistant?mode=roleplay&scenario=roleplay_hotel";
  const HEARD = { data: { transcription: "Une chambre, s'il vous plaît.", ai_response_text: "Bien sûr.", conversation_id: 3 } };
  const record = async (user) => {
    await user.click(button(voice));
    await user.click(await screen.findByRole("button", { name: stopRecording }));
  };
  // Another scene, or plain conversation, chosen in the History drawer.
  async function choose(user, ...names) {
    await user.click(button(en.assistant.header.conversations));
    const drawer = screen.getByRole("dialog", { name: en.assistant.drawer.conversationsTitle });
    for (const name of names) await user.click(within(drawer).getByRole("button", { name }));
    await user.keyboard("{Escape}");
  }
  const toMarket = (user) => choose(user, /Au marché/);

  it.each([[HOTEL, "roleplay_hotel"], ["/assistant", "conversation"]])("both go with the mode of %s", async (entry, mode) => {
    const user = userEvent.setup();
    api.sendVoiceChat.mockResolvedValueOnce(HEARD);
    const { container } = renderPage({ entry });
    await resumed();
    const file = await attach(user, container);
    await user.click(button(en.assistant.composer.send));
    await within(log()).findByText("Une boulangerie.");
    expect(api.sendImageQuery).toHaveBeenLastCalledWith(file, "", 3, mode);
    await record(user);
    await within(log()).findByText("Bien sûr.");
    expect(api.sendVoiceChat).toHaveBeenLastCalledWith(expect.any(Blob), 3, mode);
  });

  it("both go with the scene chosen since the page opened", async () => {
    const user = userEvent.setup();
    api.sendVoiceChat.mockResolvedValueOnce(HEARD);
    const { container } = renderPage({ entry: HOTEL });
    await resumed();
    await toMarket(user);
    await record(user);
    await within(log()).findByText("Bien sûr.");
    expect(api.sendVoiceChat).toHaveBeenLastCalledWith(expect.any(Blob), 3, "roleplay_market");
    const file = await attach(user, container);
    await user.click(button(en.assistant.composer.send));
    await within(log()).findByText("Une boulangerie.");
    expect(api.sendImageQuery).toHaveBeenLastCalledWith(file, "", 3, "roleplay_market");
  });

  it("a kept recording is sent again with the scene it was spoken in", async () => {
    const user = userEvent.setup();
    api.sendVoiceChat.mockRejectedValueOnce(DOWN).mockRejectedValueOnce(DOWN).mockResolvedValueOnce(HEARD);
    renderPage({ entry: HOTEL });
    await resumed();
    await record(user);
    await screen.findByRole("button", { name: sendAgain });
    await toMarket(user);
    await user.click(button(sendAgain));
    await waitFor(() => expect(api.sendVoiceChat).toHaveBeenCalledTimes(2));
    // It fails once more, and is still the hotel's.
    await user.click(await screen.findByRole("button", { name: sendAgain }));
    await within(log()).findByText("Bien sûr.");
    expect(api.sendVoiceChat.mock.calls.map((call) => call[2])).toEqual(Array(3).fill("roleplay_hotel"));
  });

  it("a recording stopped while a message is on its way keeps the scene it was spoken in", async () => {
    const user = userEvent.setup();
    let answer;
    api.sendChatMessage.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    api.sendVoiceChat.mockResolvedValueOnce(HEARD);
    renderPage({ entry: HOTEL });
    await resumed();
    await user.type(field(), "Bonjour");
    await user.click(button(voice));
    await screen.findByRole("button", { name: stopRecording });
    await user.click(button(en.assistant.composer.send));
    await user.click(button(stopRecording));
    await screen.findByRole("button", { name: sendAgain });
    await act(async () => answer({ data: { reply: "Voilà.", conversation_id: 3, blocks: [] } }));
    await toMarket(user);
    await user.click(button(sendAgain));
    await within(log()).findByText("Bien sûr.");
    expect(api.sendVoiceChat).toHaveBeenLastCalledWith(expect.any(Blob), 3, "roleplay_hotel");
  });

  it("the cards of a picture's answer are shown under it", async () => {
    const user = userEvent.setup();
    api.sendImageQuery.mockResolvedValueOnce({
      data: {
        ai_response: "Une boulangerie.",
        conversation_id: 3,
        blocks: [{ type: "expression", fr: "avoir la pêche", en: "to feel great" }],
      },
    });
    const { container } = renderPage();
    await resumed();
    await attach(user, container);
    await user.click(button(en.assistant.composer.send));
    expect(await within(log()).findByText("avoir la pêche")).toBeInTheDocument();
  });
});

describe("Assistant: a prompt from a link", () => {
  it.each([false, true])("starts a new chat and is sent once (strict mode: %s)", async (strict) => {
    const user = userEvent.setup();
    renderPage({ entry: "/", strict });
    await user.click(screen.getByRole("link", { name: "Ask the assistant" }));
    expect(await within(log()).findByText("Voilà.")).toBeInTheDocument();
    expect(api.sendChatMessage).toHaveBeenCalledTimes(1);
    expect(api.sendChatMessage).toHaveBeenCalledWith(PROMPT, "grammar_explanation", null);
    // No old chat was opened, and the field is free.
    expect(api.getConversation).not.toHaveBeenCalled();
    expect(within(log()).getAllByText(PROMPT)).toHaveLength(1);
    expect(field()).toHaveValue("");
    // The address keeps the mode, not the prompt.
    expect(place.search).toBe("?mode=grammar_explanation");
    expect(place.state).toBeNull();
  });

  it("Back and forward send nothing more", async () => {
    const user = userEvent.setup();
    renderPage({ entry: "/" });
    await user.click(screen.getByRole("link", { name: "Ask the assistant" }));
    await within(log()).findByText("Voilà.");
    await act(async () => place.navigate(-1));
    await screen.findByRole("link", { name: "Ask the assistant" });
    await act(async () => place.navigate(1));
    await resumed();
    expect(field()).toHaveValue("");
    expect(api.sendChatMessage).toHaveBeenCalledTimes(1);
  });

  it("a reload opens the address that is left, and sends nothing", async () => {
    const user = userEvent.setup();
    const first = renderPage({ entry: "/" });
    await user.click(screen.getByRole("link", { name: "Ask the assistant" }));
    await within(log()).findByText("Voilà.");
    const { pathname, search, state } = place;
    first.unmount();
    renderPage({ entry: { pathname, search, state } });
    await resumed();
    expect(api.sendChatMessage).toHaveBeenCalledTimes(1);
  });

  it("a prompt whose reply fails waits in the field, not in the address", async () => {
    const user = userEvent.setup();
    api.sendChatMessage.mockRejectedValueOnce(DOWN);
    renderPage({ entry: "/" });
    await user.click(screen.getByRole("link", { name: "Ask the assistant" }));
    await screen.findByRole("alert");
    expect(field()).toHaveValue(PROMPT);
    expect(place.search).toBe("?mode=grammar_explanation");
  });

  it("an address opened from outside the app fills the field of a new chat and waits for Send", async () => {
    const user = userEvent.setup();
    renderPage({ entry: ASK });
    expect(field()).toHaveValue(PROMPT);
    // The list has arrived, and no old chat was opened.
    await screen.findByRole("button", { name: "Le week-end" });
    expect(api.getConversation).not.toHaveBeenCalled();
    expect(api.sendChatMessage).not.toHaveBeenCalled();
    expect(place.search).toBe("?mode=grammar_explanation");
    await user.type(field(), "{Enter}");
    await within(log()).findByText("Voilà.");
    expect(api.sendChatMessage).toHaveBeenCalledWith(PROMPT, "grammar_explanation", null);
    expect(api.sendChatMessage).toHaveBeenCalledTimes(1);
  });

  it("a question typed on Today goes to a new chat too, and never to the address", async () => {
    renderPage({ entry: { pathname: "/assistant", state: { prompt: "Ma question" } } });
    await screen.findByRole("button", { name: "Le week-end" });
    expect(field()).toHaveValue("Ma question");
    expect(api.getConversation).not.toHaveBeenCalled();
    expect(place.search).toBe("");
  });
});

describe("Assistant: the address of a sent picture", () => {
  async function sendPicture() {
    const user = userEvent.setup();
    const page = renderPage();
    await resumed();
    await attach(user, page.container);
    await user.click(button(en.assistant.composer.send));
    await within(log()).findByText("Une boulangerie.");
    return { user, page };
  }

  it("lives as long as the picture is shown", async () => {
    await sendPicture();
    const { src } = within(log()).getByRole("img", { name: "Uploaded" });
    expect([...live]).toEqual([src]);
  });

  it("is given back when another chat is opened", async () => {
    const { user } = await sendPicture();
    await user.click(screen.getByRole("button", { name: "Au café" }));
    await within(log()).findByText("Tout de suite !");
    expect(live.size).toBe(0);
  });

  it("is given back when the page goes away", async () => {
    const { page } = await sendPicture();
    page.unmount();
    expect(live.size).toBe(0);
  });
});

describe("Assistant: the chat it opens", () => {
  const list = (...results) => api.getConversations.mockResolvedValue({ data: { results } });

  it("is the newest with messages that is no agent's; all of them stay in the list", async () => {
    list(
      chat(8, "Tuteur, nouvelle session", { context: "agent:tuteur", message_count: 0 }),
      chat(7, "Tuteur, le passé", { context: "agent:tuteur" }),
      chat(6, "Telegram chat", { context: "telegram", message_count: 0 }),
      chat(3, "Le week-end"),
      chat(2, "Au café"),
    );
    renderPage();
    await resumed();
    expect(api.getConversation).toHaveBeenCalledTimes(1);
    expect(api.getConversation).toHaveBeenCalledWith(3);
    expect(button("Tuteur, nouvelle session")).toBeInTheDocument();
    expect(button("Telegram chat")).toBeInTheDocument();
  });

  it("is a new one when none fits", async () => {
    const user = userEvent.setup();
    list(chat(8, "Tuteur, nouvelle session", { context: "agent:tuteur" }), chat(6, "Telegram chat", { message_count: 0 }));
    renderPage();
    await screen.findByRole("button", { name: "Telegram chat" });
    expect(api.getConversation).not.toHaveBeenCalled();
    await user.type(field(), "Bonjour{Enter}");
    expect(api.sendChatMessage).toHaveBeenCalledWith("Bonjour", "conversation", null);
  });

  it("the list is read again after a turn in the open chat", async () => {
    const user = userEvent.setup();
    api.sendChatMessage.mockResolvedValue({ data: { reply: "Voilà.", conversation_id: 3, blocks: [] } });
    renderPage();
    await resumed();
    const before = api.getConversations.mock.calls.length;
    list(chat(3, "Le week-end, encore"), chat(2, "Au café"));
    await user.type(field(), "Bonjour{Enter}");
    expect(await screen.findByRole("button", { name: "Le week-end, encore" })).toBeInTheDocument();
    expect(api.getConversations.mock.calls.length).toBe(before + 1);
  });

  it("the list is not read again when another chat is opened, or a new one", async () => {
    const user = userEvent.setup();
    renderPage();
    await resumed();
    await user.click(button("Au café"));
    await within(log()).findByText("Tout de suite !");
    await user.click(within(screen.getByRole("navigation", { name: en.assistant.recentSessions })).getByRole("button", { name: en.assistant.newChat }));
    expect(api.getConversations).toHaveBeenCalledTimes(1);
    // The turn that begins the new chat reads it, once.
    await user.type(field(), "Bonjour{Enter}");
    await within(log()).findByText("Voilà.");
    expect(api.getConversations).toHaveBeenCalledTimes(2);
  });
});

describe("Assistant: a chat opened while something is sent", () => {
  const { voice, stopRecording } = en.assistant.composer;
  const TEXT = "Je prends du pain.";
  const HEARD = { data: { transcription: "Je voudrais du pain.", ai_response_text: "Voilà ton pain.", conversation_id: 3 } };
  const STORED = [...THREADS[3], { id: 33, role: "user", content: TEXT }, { id: 34, role: "assistant", content: "Voilà." }];
  function later() {
    let settle;
    const promise = new Promise((resolve, reject) => { settle = { resolve, reject }; });
    return { promise, ...settle };
  }
  const answer = { data: { reply: "Voilà.", conversation_id: 3, blocks: [], user_message_id: 33 } };
  const shown = (title) => expect(button(title)).toHaveAttribute("aria-current", "true");
  const times = (text) => within(log()).queryAllByText(text).length;
  // The next chat asked for waits for the test.
  function holdNext() {
    const held = later();
    api.getConversation.mockReturnValueOnce(held.promise);
    return held;
  }
  const cafe = { data: { id: 2, messages: THREADS[2] } };

  async function sendText() {
    const user = userEvent.setup();
    const reply = later();
    api.sendChatMessage.mockReturnValueOnce(reply.promise);
    const page = renderPage();
    await resumed();
    await user.type(field(), `${TEXT}{Enter}`);
    // From here on the server has the turn.
    const store = () => api.getConversation.mockImplementation(async (id) => ({
      data: { id, messages: structuredClone(id === 3 ? STORED : THREADS[id]) },
    }));
    return { user, page, reply, store };
  }

  it.each(["stopped", "sent again"])("a recording %s before the other chat has opened stays in its chat, and so does the page", async (how) => {
    const user = userEvent.setup();
    renderPage();
    await resumed();
    if (how === "sent again") api.sendVoiceChat.mockRejectedValueOnce(DOWN);
    await user.click(button(voice));
    if (how === "sent again") {
      await user.click(await screen.findByRole("button", { name: stopRecording }));
      await screen.findByRole("button", { name: en.assistant.recording.sendAgain });
    }
    api.sendVoiceChat.mockResolvedValueOnce(HEARD);
    const other = holdNext();
    await user.click(button("Au café"));
    await user.click(await screen.findByRole("button", { name: how === "stopped" ? stopRecording : en.assistant.recording.sendAgain }));
    await within(log()).findByText("Voilà ton pain.");
    await act(async () => other.resolve(cafe));

    expect(api.sendVoiceChat.mock.lastCall[1]).toBe(3);
    expect(within(log()).getByText("Ce week-end, je vais au marché.")).toBeInTheDocument();
    expect(times("Tout de suite !")).toBe(0);
    shown("Le week-end");
    expect(times(en.assistant.thinking)).toBe(0);
    await user.type(field(), "Merci{Enter}");
    expect(api.sendChatMessage).toHaveBeenCalledWith("Merci", "conversation", 3);
  });

  it("a recording that keeps the page in its chat leaves no earlier messages loading", async () => {
    const user = userEvent.setup();
    api.getConversation.mockResolvedValueOnce({ data: { id: 3, messages: THREADS[3], has_more: true, next_before: 31 } });
    renderPage();
    await resumed();
    await user.click(button(voice));
    holdNext();
    await user.click(button("Au café"));
    const before = holdNext();
    await user.click(button(en.assistant.earlier.show));
    api.sendVoiceChat.mockResolvedValueOnce(HEARD);
    await user.click(await screen.findByRole("button", { name: stopRecording }));
    await within(log()).findByText("Voilà ton pain.");
    await act(async () => before.resolve({ data: { id: 3, messages: [], has_more: false } }));
    expect(button(en.assistant.earlier.show)).toBeEnabled();
  });

  it("a recording handed over once the other chat is shown goes to that one", async () => {
    const user = userEvent.setup();
    renderPage();
    await resumed();
    await user.click(button(voice));
    const handOver = later();
    mic.ready = handOver.promise;
    const other = holdNext();
    await user.click(button("Au café"));
    await user.click(await screen.findByRole("button", { name: stopRecording }));
    await act(async () => other.resolve(cafe));
    api.sendVoiceChat.mockResolvedValueOnce({ data: { ...HEARD.data, conversation_id: 2 } });
    await act(async () => handOver.resolve());
    expect(await within(log()).findByText("Voilà ton pain.")).toBeInTheDocument();
    expect(api.sendVoiceChat.mock.lastCall[1]).toBe(2);
    shown("Au café");
  });

  it.each(["left and opened again", "clicked in the list"])("a reply is shown in its chat, %s meanwhile", async (how) => {
    const { user, reply, store } = await sendText();
    if (how === "left and opened again") {
      await user.click(button("Au café"));
      await within(log()).findByText("Tout de suite !");
    }
    await user.click(button("Le week-end"));
    await resumed();
    store();
    await act(async () => reply.resolve(answer));
    expect(await within(log()).findByText("Voilà.")).toBeInTheDocument();
    expect([times(TEXT), times("Voilà.")]).toEqual([1, 1]);
    expect(times(en.assistant.thinking)).toBe(0);
    expect(field()).toBeEnabled();
  });

  it("a reply that comes while its chat is being read is not lost to what was read before it", async () => {
    const { user, reply, store } = await sendText();
    const old = holdNext();
    await user.click(button("Le week-end"));
    store();
    await act(async () => reply.resolve(answer));
    await act(async () => old.resolve({ data: { id: 3, messages: THREADS[3] } }));
    expect(await within(log()).findByText("Voilà.")).toBeInTheDocument();
    expect(times(TEXT)).toBe(1);
  });

  it.each(["before", "after"])("a chat that will not open, %s the reply: the reply is shown, and the error stays", async (when) => {
    const { user, reply, store } = await sendText();
    const other = holdNext();
    await user.click(button("Au café"));
    store();
    if (when === "before") await act(async () => other.reject(new Error("offline")));
    await act(async () => reply.resolve(answer));
    if (when === "after") await act(async () => other.reject(new Error("offline")));
    expect(await within(log()).findByText("Voilà.")).toBeInTheDocument();
    expect(times(TEXT)).toBe(1);
    expect(screen.getByRole("alert")).toHaveTextContent(en.assistant.errors.loadConversation);
    shown("Le week-end");
  });

  it("a reply that comes while another chat opens does not hold that one back", async () => {
    const { user, reply, store } = await sendText();
    const other = holdNext();
    await user.click(button("Au café"));
    store();
    await act(async () => reply.resolve(answer));
    await act(async () => other.resolve(cafe));
    expect(await within(log()).findByText("Tout de suite !")).toBeInTheDocument();
    shown("Au café");
    expect(times("Voilà.")).toBe(0);
    expect(field()).toBeEnabled();
  });

  it.each(["signed out", "someone else signed in", "the page left"])("a late reply asks for nothing: %s", async (how) => {
    const { user, page, reply } = await sendText();
    await user.click(button("Le week-end"));
    await resumed();
    if (how === "the page left") page.unmount();
    else {
      dropAllUnsent();
      localStorage.removeItem("access_token");
      if (how !== "signed out") localStorage.setItem("access_token", token(8));
    }
    api.getConversation.mockClear();
    await act(async () => reply.resolve(answer));
    expect(api.getConversation).not.toHaveBeenCalled();
  });

  const CUT = [{ response: { status: 502, data: {} } }, { response: { status: 504, data: {} } }, new Error("Network Error")];
  it.each([
    ["text", "sendChatMessage", (user) => user.type(field(), `${TEXT}{Enter}`)],
    ["picture", "sendImageQuery", async (user, container) => {
      await attach(user, container);
      await user.click(button(en.assistant.composer.send));
    }],
    ["voice", "sendVoiceChat", async (user) => {
      await user.click(button(voice));
      await user.click(await screen.findByRole("button", { name: stopRecording }));
    }],
  ])("the list is read again after a failure that may have been stored: %s", async (_, call, send) => {
    for (const error of CUT) {
      const user = userEvent.setup();
      api.getConversations.mockResolvedValue({ data: { results: [] } });
      api[call].mockRejectedValueOnce(error);
      const page = renderPage();
      await act(async () => {});
      api.getConversations.mockResolvedValue({ data: { results: [chat(9, "Nouveau")] } });
      await send(user, page.container);
      expect(await screen.findByRole("button", { name: "Nouveau" })).toBeInTheDocument();
      page.unmount();
      dropAllUnsent();
    }
  });
});

describe("Assistant: leaving before the answer", () => {
  const TEXT = "Je prends du pain.";
  let settle;

  // Sends and leaves while the reply is awaited. The stand-in names the send as the API does.
  async function sendAndLeave({ text = TEXT, open = resumed } = {}) {
    const user = userEvent.setup();
    api.sendChatMessage.mockImplementationOnce((...what) => {
      nameSend(["text", ...what]);
      return new Promise((resolve, reject) => { settle = { resolve, reject }; });
    });
    const page = renderPage();
    await open();
    await user.type(field(), `${text}{Enter}`);
    return { user, page };
  }
  const answer = { data: { reply: "Voilà.", conversation_id: 3, blocks: [] } };

  it("a reply that fails meanwhile: the words are in the field when the page opens again, and not sent", async () => {
    await sendAndLeave();
    await act(async () => place.navigate("/"));
    await act(async () => settle.reject(DOWN));
    await act(async () => place.navigate("/assistant"));
    await waitFor(() => expect(field()).toHaveValue(TEXT));
    await resumed();
    expect(field()).toHaveValue(TEXT);
    expect(api.getSendState).not.toHaveBeenCalled();
    expect(api.sendChatMessage).toHaveBeenCalledTimes(1);
  });

  it("a reply that arrives meanwhile leaves nothing to put back", async () => {
    await sendAndLeave();
    expect(kept()).toHaveLength(1);
    await act(async () => place.navigate("/"));
    await act(async () => settle.resolve(answer));
    expect(kept()).toHaveLength(0);
    await act(async () => place.navigate("/assistant"));
    await resumed();
    expect(field()).toHaveValue("");
  });

  it("a closed tab: the server never stored it, so the words come back, in the chat they were for", async () => {
    const { page } = await sendAndLeave();
    page.unmount();
    api.getConversation.mockClear();
    api.getConversations.mockResolvedValue({ data: { results: [chat(2, "Au café"), chat(3, "Le week-end")] } });
    api.getSendState.mockResolvedValue({ data: { status: "unknown" } });
    renderPage();
    const said = () => screen.getAllByRole("status").filter((line) => line.textContent === en.assistant.restored);
    expect(said()).toHaveLength(0);
    await waitFor(() => expect(field()).toHaveValue(TEXT));
    expect(said()).toHaveLength(1);
    expect(api.getSendState).toHaveBeenCalledWith(kept()[0].key);
    await resumed();
    expect(api.getConversation.mock.calls).toEqual([[3]]);
    expect(api.sendChatMessage).toHaveBeenCalledTimes(1);
  });

  it("says so in French, politely", async () => {
    const { page } = await sendAndLeave();
    page.unmount();
    await i18n.changeLanguage("fr");
    try {
      api.getSendState.mockResolvedValue({ data: { status: "unknown" } });
      renderPage();
      const line = await screen.findByText(fr.assistant.restored);
      expect(line).toHaveAttribute("role", "status");
    } finally {
      await i18n.changeLanguage("en");
    }
  });

  it("words that were to start a chat come back in a new one", async () => {
    api.getConversations.mockResolvedValue({ data: { results: [] } });
    const { page } = await sendAndLeave({ open: async () => {} });
    page.unmount();
    api.getConversations.mockResolvedValue({ data: { results: [chat(3, "Le week-end")] } });
    // The list is there before the server says what became of them.
    let say;
    api.getSendState.mockReturnValue(new Promise((resolve) => { say = resolve; }));
    renderPage();
    await screen.findByRole("button", { name: "Le week-end" });
    await act(async () => say({ data: { status: "unknown" } }));
    expect(field()).toHaveValue(TEXT);
    expect(api.getConversation).not.toHaveBeenCalled();
  });

  it.each(["known to have failed", "asked about"])("strict mode puts them back once (%s)", async (how) => {
    const { page } = await sendAndLeave();
    page.unmount();
    if (how === "known to have failed") await act(async () => settle.reject(DOWN));
    api.getSendState.mockResolvedValue({ data: { status: "unknown" } });
    renderPage({ strict: true });
    await waitFor(() => expect(field()).toHaveValue(TEXT));
    await resumed();
    expect(field()).toHaveValue(TEXT);
  });

  it("what was heard of a recording comes back too", async () => {
    const user = userEvent.setup();
    let fail;
    api.sendVoiceChat.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    const page = renderPage();
    await resumed();
    await user.click(button(en.assistant.composer.voice));
    await user.click(await screen.findByRole("button", { name: en.assistant.composer.stopRecording }));
    page.unmount();
    await act(async () => fail({ response: { status: 503, data: { transcription: TEXT } } }));
    renderPage();
    await waitFor(() => expect(field()).toHaveValue(TEXT));
  });

  it("a closed tab: a turn that was stored is not offered again", async () => {
    const { page } = await sendAndLeave();
    page.unmount();
    api.getSendState.mockResolvedValue({ data: { status: "stored", conversation_id: 3 } });
    renderPage();
    await resumed();
    expect(field()).toHaveValue("");
    expect(kept()).toHaveLength(0);
  });

  it("a server that cannot say: nothing is offered, and nothing forgotten", async () => {
    const { page } = await sendAndLeave();
    page.unmount();
    api.getSendState.mockRejectedValue(new Error("Network Error"));
    renderPage();
    await resumed();
    expect(field()).toHaveValue("");
    expect(kept()[0].text).toBe(TEXT);
  });

  it("a send still being answered shows its turn once it is stored", async () => {
    const { page } = await sendAndLeave();
    page.unmount();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      api.getSendState.mockResolvedValueOnce({ data: { status: "running" } });
      api.getSendState.mockResolvedValueOnce({ data: { status: "stored", conversation_id: 3 } });
      renderPage();
      await resumed();
      api.getConversation.mockResolvedValue({
        data: { id: 3, messages: [...THREADS[3], { id: 33, role: "user", content: TEXT }] },
      });
      await act(() => vi.advanceTimersByTimeAsync(3000));
      expect(await within(log()).findByText(TEXT)).toBeInTheDocument();
      expect(field()).toHaveValue("");
    } finally {
      vi.useRealTimers();
    }
  });

  it("words that came back are kept as they are changed, and an emptied field forgets them", async () => {
    const { user } = await sendAndLeave();
    await act(async () => settle.reject(DOWN));
    await user.type(field(), " Merci.");
    expect(kept().map((entry) => entry.text)).toEqual([`${TEXT} Merci.`]);
    await user.clear(field());
    expect(kept()).toHaveLength(0);
  });

  it("another learner on this device never sees them", async () => {
    const { page } = await sendAndLeave();
    page.unmount();
    localStorage.setItem("access_token", token(8));
    api.getSendState.mockResolvedValue({ data: { status: "unknown" } });
    renderPage();
    await resumed();
    expect(field()).toHaveValue("");
    expect(api.getSendState).not.toHaveBeenCalled();
  });

  it("a recording that fails leaves words that came back before it kept", async () => {
    const { user } = await sendAndLeave();
    await act(async () => settle.reject(DOWN));
    api.sendVoiceChat.mockRejectedValueOnce(DOWN);
    await user.click(button(en.assistant.composer.voice));
    await user.click(await screen.findByRole("button", { name: en.assistant.composer.stopRecording }));
    await screen.findByRole("button", { name: en.assistant.recording.sendAgain });
    await user.clear(field());
    expect(kept()).toHaveLength(0);
  });

  it("a day later they are gone", async () => {
    const { page } = await sendAndLeave();
    page.unmount();
    const [entry] = kept();
    localStorage.setItem("lingaru:unsent-chat:7", JSON.stringify([{ ...entry, at: Date.now() - 25 * 3600 * 1000, failed: true }]));
    renderPage();
    await resumed();
    expect(field()).toHaveValue("");
  });
});

/*
 * A reply still running when the learner signs out, and fails once someone
 * else is signed in on this browser: nothing of the first learner is stored
 * or shown.
 */
describe("Assistant: someone else signs in while a reply is running", () => {
  const TEXT = "Mon quartier est calme.";
  const HEARD = { response: { status: 503, data: { transcription: TEXT } } };
  const record = async (user) => {
    await user.click(button(en.assistant.composer.voice));
    await user.click(await screen.findByRole("button", { name: en.assistant.composer.stopRecording }));
  };
  const WAYS = [
    ["text", "sendChatMessage", DOWN, (user) => user.type(field(), `${TEXT}{Enter}`)],
    ["picture", "sendImageQuery", DOWN, async (user, container) => {
      await attach(user, container);
      await user.type(field(), `${TEXT}{Enter}`);
    }],
    ["voice, heard", "sendVoiceChat", HEARD, record],
    ["voice, not heard", "sendVoiceChat", DOWN, record],
  ];

  async function start(call, send) {
    const user = userEvent.setup();
    let fail;
    api[call].mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    const page = renderPage();
    await resumed();
    await send(user, page.container);
    expect(api[call]).toHaveBeenCalledTimes(1);
    return { page, fail };
  }
  function signOut(next) {
    dropAllUnsent();
    localStorage.removeItem("access_token");
    if (next) localStorage.setItem("access_token", token(next));
  }
  function expectNothing() {
    expect(Object.keys(localStorage).filter((name) => name.includes("unsent"))).toEqual([]);
    expect(JSON.stringify({ ...localStorage })).not.toContain("quartier");
    expect(field()).toHaveValue("");
    expect(screen.queryByText(TEXT)).toBeNull();
    expect(screen.queryByText("boulangerie.png")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button", { name: en.assistant.recording.sendAgain })).toBeNull();
  }

  it.each(WAYS)("%s: on this tab", async (_, call, error, send) => {
    const { page, fail } = await start(call, send);
    page.unmount();
    signOut(8);
    renderPage();
    await resumed();
    await act(async () => fail(error));
    expectNothing();
  });

  it.each(WAYS)("%s: in another tab, this page still open", async (_, call, error, send) => {
    const { fail } = await start(call, send);
    signOut(8);
    await act(async () => fail(error));
    expectNothing();
  });

  it("a recording that was waiting goes too", async () => {
    const { fail } = await start("sendVoiceChat", record);
    await act(async () => fail(DOWN));
    let failAgain;
    api.sendVoiceChat.mockReturnValueOnce(new Promise((_, reject) => { failAgain = reject; }));
    const user = userEvent.setup();
    await record(user);
    expect(button(en.assistant.recording.sendAgain)).toBeInTheDocument();
    signOut(8);
    await act(async () => failAgain(DOWN));
    expect(screen.queryByRole("button", { name: en.assistant.recording.sendAgain })).toBeNull();
  });

  it.each(WAYS)("%s: signed out in another tab, nobody signed in", async (_, call, error, send) => {
    const { fail } = await start(call, send);
    signOut(null);
    await act(async () => fail(error));
    expectNothing();
  });
});
