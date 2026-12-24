import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

vi.mock("../navigate", () => ({ goTo: vi.fn() }));

import { postKeepalive } from "../client";

const answer = (status, data) =>
  vi.fn().mockResolvedValue({ ok: status < 400, status, json: () => Promise.resolve(data) });

describe("postKeepalive", () => {
  beforeEach(() => localStorage.setItem("access_token", "jeton"));
  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it("posts as a keepalive request with the learner's token", async () => {
    const fetch = answer(200, { saved_seq: 3, stored: true });
    vi.stubGlobal("fetch", fetch);
    const reply = await postKeepalive("/exam-prep/sessions/91/draft/", { exercise_id: 4, text: "Bonjour", seq: 3 });
    expect(reply).toEqual({ data: { saved_seq: 3, stored: true } });
    expect(fetch).toHaveBeenCalledWith("/api/exam-prep/sessions/91/draft/", {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json", Authorization: "Bearer jeton" },
      body: JSON.stringify({ exercise_id: 4, text: "Bonjour", seq: 3 }),
      signal: expect.any(AbortSignal),
    });
  });

  it("sends no token when nobody is signed in", async () => {
    localStorage.clear();
    const fetch = answer(200, {});
    vi.stubGlobal("fetch", fetch);
    await postKeepalive("/x/", {});
    expect(fetch.mock.calls[0][1].headers).toEqual({ "Content-Type": "application/json" });
  });

  it("gives up on a request still unanswered after 15 s, as the usual save does", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn(
          (_url, { signal }) =>
            new Promise((_, reject) => {
              signal.addEventListener("abort", () => reject(new DOMException("The operation was aborted.", "AbortError")));
            }),
        ),
      );
      const settled = postKeepalive("/x/", {}).then(
        () => "answered",
        (error) => error.name,
      );
      await vi.advanceTimersByTimeAsync(14_999);
      let now = "waiting";
      settled.then((v) => (now = v));
      await vi.advanceTimersByTimeAsync(0);
      expect(now).toBe("waiting");
      await vi.advanceTimersByTimeAsync(1);
      expect(await settled).toBe("AbortError");
    } finally {
      vi.useRealTimers();
    }
  });

  it("an answer whose body hangs past 15 s fails, never reads as saved", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal(
        "fetch",
        vi.fn((_url, { signal }) =>
          Promise.resolve({
            ok: true,
            status: 200,
            json: () =>
              new Promise((_, reject) => {
                signal.addEventListener("abort", () => reject(new DOMException("The operation was aborted.", "AbortError")));
              }),
          }),
        ),
      );
      const settled = postKeepalive("/x/", {}).then(
        (reply) => reply,
        (error) => error.name,
      );
      await vi.advanceTimersByTimeAsync(15_000);
      expect(await settled).toBe("AbortError");
    } finally {
      vi.useRealTimers();
    }
  });

  it("a success whose body is not JSON fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({ ok: true, status: 200, json: () => Promise.reject(new SyntaxError("bad json")) }),
    );
    await expect(postKeepalive("/x/", {})).rejects.toThrow("bad json");
  });

  it("clears its timer once answered", async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal("fetch", answer(200, {}));
      await postKeepalive("/x/", {});
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("rejects a refusal as the client does, with its status and code", async () => {
    vi.stubGlobal("fetch", answer(409, { code: "paused" }));
    await expect(postKeepalive("/x/", {})).rejects.toMatchObject({
      response: { status: 409, data: { code: "paused" } },
    });
  });
});
