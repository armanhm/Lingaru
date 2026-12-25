import { describe, it, expect, vi, beforeEach } from "vitest";

const post = vi.hoisted(() => vi.fn());
vi.mock("../client", () => ({ default: { post } }));

import { sendChatMessage, sendImageQuery } from "../assistant";

/*
 * The key of a send: the same thing sent again after a failure keeps it, so
 * the server never stores one message twice when only its answer was lost.
 */

const keyOf = (call) => (call[1] instanceof FormData ? call[1].get("send_key") : call[1].send_key);
const keys = () => post.mock.calls.map(keyOf);

beforeEach(() => {
  post.mockReset().mockResolvedValue({ data: {} });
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
});
