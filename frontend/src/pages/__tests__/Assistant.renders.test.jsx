import { describe, it, expect, vi, beforeAll, beforeEach } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import en from "../../locales/en.json";

/*
 * What a long conversation costs while the learner writes: no message is
 * rendered again by a key, the "@" list, a picture or the microphone, and one
 * that stays in the thread is not rendered again by what happens around it.
 *
 * Every message draws one Listen button, which holds back no render of its
 * own, so the renders of the stand-in below are the renders of the messages.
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
const mic = vi.hoisted(() => ({ deny: false }));
const rendered = vi.hoisted(() => ({ texts: [] }));

vi.mock("../../api/assistant", () => api);
vi.mock("../../api/memory", () => ({
  deleteMemoryNote: vi.fn(),
  getMemoryCount: vi.fn(() => Promise.resolve(0)),
  listMemoryNotes: vi.fn(() => Promise.resolve({ data: [] })),
}));
vi.mock("../../contexts/AuthContext", () => {
  const auth = { user: { username: "camille", mode: "general", target_language: "fr" } };
  return { useAuth: () => auth };
});
vi.mock("../../components/AudioPlayButton", () => ({
  default: function AudioPlayButton({ text }) {
    rendered.texts.push(text);
    return null;
  },
}));
vi.mock("../../hooks/useVoiceRecorder", async () => {
  const { useState } = await import("react");
  return {
    default: function useVoiceRecorder() {
      const [isRecording, setRecording] = useState(false);
      return {
        isRecording,
        startRecording: async () => {
          if (mic.deny) throw new Error("denied");
          setRecording(true);
        },
        stopRecording: async () => {
          setRecording(false);
          return null;
        },
      };
    },
  };
});

import Assistant from "../Assistant";

// A hundred messages, from `first` on.
const thread = (first) =>
  Array.from({ length: 100 }, (_, i) => ({
    id: first + i,
    role: i % 2 ? "assistant" : "user",
    content: `Message ${first + i}, avec **un mot**.`,
  }));

const field = () => screen.getByRole("textbox", { name: en.assistant.composer.fieldLabel });
const log = () => screen.getByRole("log", { name: en.assistant.title });
const button = (name) => screen.getByRole("button", { name });

// How many messages `change` rendered.
async function rendersOf(change) {
  rendered.texts = [];
  await change();
  return rendered.texts.length;
}

async function openLongChat() {
  const user = userEvent.setup();
  const page = render(
    <MemoryRouter initialEntries={["/assistant"]}>
      <Assistant />
    </MemoryRouter>,
  );
  await within(log()).findAllByText("un mot");
  expect(log().querySelectorAll("[data-bubble]")).toHaveLength(100);
  return { user, ...page };
}

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  URL.createObjectURL = vi.fn(() => "blob:preview");
  URL.revokeObjectURL = vi.fn();
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mic.deny = false;
  api.getConversations.mockResolvedValue({ data: { results: [{ id: 3, title: "Le week-end", message_count: 100 }] } });
  api.getConversation.mockImplementation(async (id, page) => ({
    data: page?.before
      ? { id, messages: thread(1), has_more: false, next_before: null }
      : { id, messages: thread(1001), has_more: true, next_before: 1001 },
  }));
  api.sendChatMessage.mockResolvedValue({
    data: { reply: "Voilà.", conversation_id: 3, blocks: [], user_message_id: 2001 },
  });
});

describe("Assistant: writing in a chat of a hundred messages renders none of them", () => {
  it("a key", async () => {
    const { user } = await openLongChat();
    expect(await rendersOf(() => user.type(field(), "Bonjour"))).toBe(0);
    expect(field()).toHaveValue("Bonjour");
  });

  it("the @ list: opened, walked through, taken", async () => {
    const { user } = await openLongChat();
    expect(await rendersOf(async () => {
      await user.type(field(), "@c");
      await user.keyboard("{ArrowDown}{Tab}");
    })).toBe(0);
    expect(field()).toHaveValue("@conjugate ");
  });

  it("a picture, put on and taken off", async () => {
    const { user, container } = await openLongChat();
    const photo = new File(["img"], "boulangerie.png", { type: "image/png" });
    expect(await rendersOf(async () => {
      await user.upload(container.querySelector('input[type="file"]'), photo);
      await user.click(button(en.assistant.composer.removeImage));
    })).toBe(0);
  });

  it("the microphone: on, off, refused", async () => {
    const { user } = await openLongChat();
    expect(await rendersOf(async () => {
      await user.click(button(en.assistant.composer.voice));
      await user.click(await screen.findByRole("button", { name: en.assistant.composer.stopRecording }));
      mic.deny = true;
      await user.click(button(en.assistant.composer.voice));
      await screen.findByRole("alert");
    })).toBe(0);
  });
});

describe("Assistant: what stays in the thread is not rendered again", () => {
  it("by a message sent and its reply", async () => {
    const { user } = await openLongChat();
    await user.type(field(), "Bonjour");
    await rendersOf(async () => {
      await user.keyboard("{Enter}");
      await within(log()).findByText("Voilà.");
    });
    expect(rendered.texts.filter((text) => text.startsWith("Message"))).toEqual([]);
  });

  it("by a drawer that opens and shuts", async () => {
    const { user } = await openLongChat();
    expect(await rendersOf(async () => {
      await user.click(button(en.assistant.header.conversations));
      await user.keyboard("{Escape}");
    })).toBe(0);
  });

  it("by earlier messages put in on top, not even a reply that just came", async () => {
    const { user } = await openLongChat();
    await user.type(field(), "Bonjour{Enter}");
    const reply = (await within(log()).findByText("Voilà.")).closest("[data-bubble]");
    const count = await rendersOf(async () => {
      await user.click(button(en.assistant.earlier.show));
      await within(log()).findByText(/Message 1,/);
    });
    expect(count).toBe(100); // the earlier ones, once each
    // The same bubble, so what plays or was answered in it goes on.
    expect(within(log()).getByText("Voilà.").closest("[data-bubble]")).toBe(reply);
  });

  it("the learner's bubble stays the same one when its message is stored", async () => {
    const { user } = await openLongChat();
    let answer;
    api.sendChatMessage.mockReturnValueOnce(new Promise((resolve) => { answer = resolve; }));
    await user.type(field(), "Bonjour{Enter}");
    const mine = within(log()).getByText("Bonjour").closest("[data-bubble]");
    await act(async () => answer({ data: { reply: "Voilà.", conversation_id: 3, blocks: [], user_message_id: 2001 } }));
    expect(within(log()).getByText("Bonjour").closest("[data-bubble]")).toBe(mine);
  });
});
