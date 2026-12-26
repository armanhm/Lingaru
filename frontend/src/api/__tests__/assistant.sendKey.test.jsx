import { describe, it, expect, vi, beforeEach } from "vitest";

const post = vi.hoisted(() => vi.fn());
vi.mock("../client", () => ({ default: { post } }));

import { sendChatMessage, sendImageQuery, sendVoiceChat } from "../assistant";
import { dropAllUnsent, keepUnsent } from "../../lib/unsentChat";

/*
 * The key of a send: the same thing sent again after a failure keeps it, so
 * the server never stores one message twice when only its answer was lost.
 */

const FILE = new File(["img"], "a.png", { type: "image/png" });
const keyOf = (call) => (call[1] instanceof FormData ? call[1].get("send_key") : call[1].send_key);
const keys = () => post.mock.calls.map(keyOf);

beforeEach(() => {
  post.mockReset().mockResolvedValue({ data: {} });
  localStorage.clear();
});

describe("a message with an @agent", () => {
  it("goes as it was written, with the agent's key and nothing else", async () => {
    await sendChatMessage("@vocab marché", "conversation", 3, null, { mention: "vocab" });
    await sendChatMessage("Oui", "conversation", 3);
    const [asked, plain] = post.mock.calls.map(([, body]) => JSON.parse(JSON.stringify(body)));
    expect(asked).toEqual({
      message: "@vocab marché",
      mode: "conversation",
      conversation_id: 3,
      agent_slug: null,
      mention: "vocab",
      send_key: expect.any(String),
    });
    expect(plain).not.toHaveProperty("mention");
  });

  it("keeps the key of the send, and the agent's, when it is sent again", async () => {
    post.mockRejectedValueOnce(new Error("Network Error"));
    const ask = () => sendChatMessage("@vocab marché", "conversation", 3, null, { mention: "vocab" });
    await expect(ask()).rejects.toThrow("Network Error");
    await ask();
    const [first, second] = post.mock.calls.map(([, body]) => body);
    expect(first).toMatchObject({ mention: "vocab", send_key: expect.any(String) });
    expect(second).toEqual(first);
  });
});

describe("the key of a send", () => {
  it("is new for each message that is answered", async () => {
    await sendChatMessage("Oui", "conversation", 3);
    await sendChatMessage("Oui", "conversation", 3);
    const [first, second] = keys();
    expect(first).toMatch(/^.{8,64}$/);
    expect(second).not.toBe(first);
  });

  it("stays the same until the same message is answered", async () => {
    post.mockRejectedValueOnce(new Error("Network Error")).mockRejectedValueOnce(new Error("Network Error"));
    await expect(sendChatMessage("Oui", "conversation", 3)).rejects.toThrow("Network Error");
    await expect(sendChatMessage("Oui", "conversation", 3)).rejects.toThrow("Network Error");
    await sendChatMessage("Oui", "conversation", 3);
    await sendChatMessage("Oui", "conversation", 3);
    const [first, second, third, fourth] = keys();
    expect([second, third]).toEqual([first, first]);
    expect(fourth).not.toBe(first);
  });

  it("is new for other words, or for another chat", async () => {
    post.mockRejectedValue(new Error("Network Error"));
    await sendChatMessage("Oui", "conversation", 3).catch(() => {});
    await sendChatMessage("Non", "conversation", 3).catch(() => {});
    await sendChatMessage("Non", "conversation", 4).catch(() => {});
    expect(new Set(keys()).size).toBe(3);
  });

  it("follows a picture with its question", async () => {
    const file = new File(["img"], "a.png", { type: "image/png" });
    post.mockRejectedValueOnce(new Error("Network Error"));
    await sendImageQuery(file, "Quoi ?", 3).catch(() => {});
    await sendImageQuery(file, "Quoi ?", 3);
    const [first, second] = keys();
    expect(first).toMatch(/^.{8,64}$/);
    expect(second).toBe(first);
  });

  it("follows a recording", async () => {
    const recording = new Blob(["voice"], { type: "audio/webm" });
    post.mockRejectedValueOnce(new Error("Network Error"));
    await sendVoiceChat(recording, 3).catch(() => {});
    await sendVoiceChat(recording, 3);
    await sendVoiceChat(recording, 3);
    const [first, second, third] = keys();
    expect(first).toMatch(/^.{8,64}$/);
    expect(second).toBe(first);
    expect(third).not.toBe(first);
  });

  it("sends the mode of a picture and of a recording, plain conversation by default", async () => {
    const file = new File(["img"], "a.png", { type: "image/png" });
    const recording = new Blob(["voice"], { type: "audio/webm" });
    await sendImageQuery(file, "", 3, "roleplay_hotel");
    await sendVoiceChat(recording, 3, "roleplay_hotel");
    await sendImageQuery(file);
    await sendVoiceChat(recording);
    expect(post.mock.calls.map(([, body]) => body.get("mode")))
      .toEqual(["roleplay_hotel", "roleplay_hotel", "conversation", "conversation"]);
  });

  it.each([
    ["picture", (file, mode) => sendImageQuery(file, "Quoi ?", 3, mode)],
    ["recording", (file, mode) => sendVoiceChat(file, 3, mode)],
  ])("of a %s that failed is repeated in the same scene, and new in another", async (_, send) => {
    const file = new File(["img"], "a.png", { type: "image/png" });
    post.mockRejectedValue(new Error("Network Error"));
    await send(file, "roleplay_hotel").catch(() => {});
    await send(file, "roleplay_hotel").catch(() => {});
    await send(file, "roleplay_market").catch(() => {});
    const [first, second, third] = keys();
    expect(second).toBe(first);
    expect(third).not.toBe(first);
  });

  it("outlives the page with the words that were kept", async () => {
    localStorage.setItem("access_token", `h.${btoa(JSON.stringify({ user_id: 7 }))}.s`);
    post.mockReturnValueOnce(new Promise(() => {})); // the tab closes before the answer
    const id = keepUnsent({ place: "ask", text: "Oui", chat: 3 });
    sendChatMessage("Oui", "conversation", 3);
    keepUnsent({ id, place: "ask", text: "Oui", chat: 3 });
    await sendChatMessage("Oui", "conversation", 3);
    keepUnsent({ id, place: "ask", text: "Non", chat: 3 });
    await sendChatMessage("Non", "conversation", 3);
    const [first, second, third] = keys();
    expect(second).toBe(first);
    expect(third).not.toBe(first);
  });

  it("ends at sign-out, with the send itself; the next learner starts with a new one", async () => {
    const token = (id) => `h.${btoa(JSON.stringify({ user_id: id }))}.s`;
    localStorage.setItem("access_token", token(7));
    // As axios does: a request that is ended rejects.
    post.mockImplementationOnce((url, body, { signal }) =>
      new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("canceled")))));
    const sent = sendChatMessage("Oui", "conversation", 3);
    dropAllUnsent();
    localStorage.setItem("access_token", token(8));
    await expect(sent).rejects.toThrow("canceled");

    await sendChatMessage("Oui", "conversation", 3);
    const [first, second] = keys();
    expect(second).not.toBe(first);
    expect(post.mock.calls[1][2].signal.aborted).toBe(false);
  });

  it("of a recording is the same after a text was sent meanwhile; the same words are not", async () => {
    const recording = new Blob(["voice"], { type: "audio/webm" });
    post.mockRejectedValueOnce(new Error("Network Error")).mockRejectedValueOnce(new Error("Network Error"));
    await sendChatMessage("Oui", "conversation", 3).catch(() => {});
    await sendVoiceChat(recording, 3).catch(() => {});
    await sendChatMessage("Oui", "conversation", 3);
    await sendVoiceChat(recording, 3);
    const [text, voice, textLater, voiceAgain] = keys();
    expect(voiceAgain).toBe(voice);
    expect(textLater).not.toBe(text);
  });

  it.each([
    ["message", (level) => sendChatMessage("Oui", "conversation", 3, null, { level })],
    ["picture", (level) => sendImageQuery(FILE, "Quoi ?", 3, "conversation", { level })],
    ["recording", (level) => sendVoiceChat(FILE, 3, "conversation", { level })],
  ])("of a %s stays the same with another level, which goes along only when there is news", async (_, send) => {
    post.mockRejectedValue(new Error("Network Error"));
    for (const level of ["A2", "B1", "", null, undefined]) await send(level).catch(() => {});
    expect(new Set(keys()).size).toBe(1);
    const levels = post.mock.calls.map(([, body]) =>
      body instanceof FormData ? body.getAll("level") : [body.level].filter((l) => l != null));
    expect(levels).toEqual([["A2"], ["B1"], [""], [], []]);
  });
});
