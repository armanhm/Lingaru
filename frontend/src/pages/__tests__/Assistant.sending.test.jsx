import { StrictMode, useEffect } from "react";
import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import en from "../../locales/en.json";

/*
 * Which chat a message goes to, and what is left when its reply fails: the
 * bubble goes, the words are back in the field, and a prompt handed over by a
 * link starts a chat of its own, once. The API and the microphone are
 * stand-ins.
 */

const api = vi.hoisted(() => ({
  sendChatMessage: vi.fn(),
  getConversations: vi.fn(),
  getConversation: vi.fn(),
  sendImageQuery: vi.fn(),
  sendVoiceChat: vi.fn(),
  getMessageCorrections: vi.fn(),
  dismissCorrection: vi.fn(),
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
beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

beforeEach(() => {
  vi.clearAllMocks();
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
    data: { results: [{ id: 3, title: "Le week-end" }, { id: 2, title: "Au café" }] },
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
    expect(await screen.findByRole("alert")).toHaveTextContent(DOWN.response.data.detail);
    expect(field()).toHaveValue("Je prends du pain.");
    expect(field()).toBeEnabled();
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
    expect(api.sendImageQuery).toHaveBeenLastCalledWith(file, "C'est quoi ?", 3);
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
    expect(await screen.findByRole("alert")).toHaveTextContent("Down.");
    expect(field()).toHaveValue("Bonjour !\nJe voudrais du pain.");
    expect(within(log()).queryByText(en.assistant.placeholderBubble.voice)).toBeNull();
  });

  it("voice: a recording that was not heard keeps the draft", async () => {
    const user = userEvent.setup();
    api.sendVoiceChat.mockRejectedValue(DOWN);
    renderPage();
    await resumed();
    await user.type(field(), "Bonjour !");
    await user.click(button(en.assistant.composer.voice));
    await user.click(await screen.findByRole("button", { name: en.assistant.composer.stopRecording }));
    await screen.findByRole("alert");
    expect(field()).toHaveValue("Bonjour !");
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
