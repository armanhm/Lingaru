import { describe, it, expect, vi, beforeEach } from "vitest";
import client from "../client";
import { checkPronunciation, transcribeAudio } from "../media";
import { sendVoiceChat } from "../assistant";

vi.mock("../client", () => ({ default: { get: vi.fn(), post: vi.fn() } }));

const sent = () => client.post.mock.calls[0][1].get("audio");

beforeEach(() => client.post.mockReset());

describe.each([
  ["checkPronunciation", (blob) => checkPronunciation(blob, "bonjour", 1), "recording"],
  ["transcribeAudio", (blob) => transcribeAudio(blob), "recording"],
  ["sendVoiceChat", (blob) => sendVoiceChat(blob), "voice"],
])("%s", (_name, send, base) => {
  it.each([
    ["audio/webm;codecs=opus", "webm"],
    ["audio/mp4", "mp4"],
    ["audio/aac", "aac"],
    ["audio/ogg;codecs=opus", "ogg"],
    ["audio/mpeg", "mp3"],
    ["audio/wav", "wav"],
    ["", "webm"],
  ])("names a %j recording .%s and keeps its type", (type, extension) => {
    send(new Blob(["x"], { type }));
    expect(sent().name).toBe(`${base}.${extension}`);
    expect(sent().type).toBe(type);
  });
});
