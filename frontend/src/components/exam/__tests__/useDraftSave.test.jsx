import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

vi.mock("../../../api/examPrep", () => ({ saveExamDraft: vi.fn() }));

import { saveExamDraft } from "../../../api/examPrep";
import { useDraftSave } from "../useDraftSave";

const ok = (_session, { seq }) => Promise.resolve({ data: { saved_seq: seq } });
const refused = (status, code) => Promise.reject({ response: { status, data: { code } } });
const offline = () => Promise.reject(new Error("offline"));

// A reply the test sends when it wants to.
function held() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const wait = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));

const base = { sessionId: 7, exerciseId: 11, text: "", enabled: true };

function setup(extra = {}) {
  const hook = renderHook((props) => useDraftSave(props), { initialProps: { ...base, ...extra } });
  let props = { ...base, ...extra };
  const set = (next) => {
    props = { ...props, ...next };
    hook.rerender(props);
  };
  const flush = async () => {
    let done;
    await act(async () => {
      done = await hook.result.current.flush();
    });
    return done;
  };
  return { ...hook, set, flush, type: (text) => set({ text }) };
}

const sent = () => saveExamDraft.mock.calls.map(([, body]) => body);

function hide() {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("useDraftSave", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    saveExamDraft.mockReset().mockImplementation(ok);
  });
  afterEach(() => {
    delete document.visibilityState;
    vi.useRealTimers();
  });

  it("saves 3000 ms after the last change", async () => {
    const h = setup();
    h.type("Bon");
    await wait(2000);
    h.type("Bonjour");
    await wait(2999);
    expect(saveExamDraft).not.toHaveBeenCalled();
    expect(h.result.current.state).toBe("idle");
    expect(h.result.current.unsaved).toBe(true);
    await wait(1);
    expect(saveExamDraft.mock.calls).toEqual([[7, { exerciseId: 11, text: "Bonjour", seq: 1 }]]);
    expect(h.result.current.state).toBe("saved");
    expect(h.result.current.unsaved).toBe(false);
  });

  it("does not save the text it started with", async () => {
    const h = setup({ text: "Déjà là" });
    await wait(10_000);
    await h.flush();
    expect(saveExamDraft).not.toHaveBeenCalled();
    expect(h.result.current.state).toBe("idle");
  });

  it("starts above the resumed seq", async () => {
    const h = setup({ initialSeq: 41 });
    h.type("a");
    await wait(3000);
    h.type("ab");
    await wait(3000);
    expect(sent().map((b) => b.seq)).toEqual([42, 43]);
  });

  it("flush saves at once and resolves after the reply", async () => {
    const reply = held();
    saveExamDraft.mockReturnValueOnce(reply.promise);
    const h = setup();
    h.type("a");
    let done = null;
    await act(async () => {
      h.result.current.flush().then((value) => (done = value));
    });
    expect(sent()).toEqual([{ exerciseId: 11, text: "a", seq: 1 }]);
    expect(h.result.current.state).toBe("saving");
    expect(done).toBeNull();
    await act(async () => reply.resolve({ data: { saved_seq: 1 } }));
    expect(done).toBe(true);
    expect(h.result.current.state).toBe("saved");
    // The debounce that was waiting has nothing left to send.
    await wait(5000);
    expect(saveExamDraft).toHaveBeenCalledTimes(1);
  });

  it("flush waits for a save already on its way instead of sending it twice", async () => {
    const reply = held();
    saveExamDraft.mockReturnValueOnce(reply.promise);
    const h = setup();
    h.type("a");
    await wait(3000);
    let done = null;
    await act(async () => {
      h.result.current.flush().then((value) => (done = value));
    });
    expect(saveExamDraft).toHaveBeenCalledTimes(1);
    expect(done).toBeNull();
    await act(async () => reply.resolve({ data: { saved_seq: 1 } }));
    expect(done).toBe(true);
  });

  it("keeps the previous task's text across a task change", async () => {
    const h = setup();
    h.type("un");
    h.set({ exerciseId: 12, text: "" });
    await wait(3000);
    expect(sent()).toEqual([{ exerciseId: 11, text: "un", seq: 1 }]);
    h.type("deux");
    await h.flush();
    expect(sent()[1]).toEqual({ exerciseId: 12, text: "deux", seq: 2 });
  });

  it("saves when the page is hidden", async () => {
    const h = setup();
    h.type("a");
    await act(async () => hide());
    expect(sent()).toEqual([{ exerciseId: 11, text: "a", seq: 1 }]);
  });

  it("retries after 2, 5, 10 and then every 10 seconds, keeping the text", async () => {
    saveExamDraft.mockImplementation(offline);
    const h = setup();
    h.type("a");
    await wait(3000);
    expect(h.result.current.state).toBe("retrying");
    let calls = 1;
    for (const delay of [2000, 5000, 10_000, 10_000]) {
      await wait(delay - 1);
      expect(saveExamDraft).toHaveBeenCalledTimes(calls);
      await wait(1);
      expect(saveExamDraft).toHaveBeenCalledTimes(++calls);
    }
    expect(sent().map((b) => b.text)).toEqual(["a", "a", "a", "a", "a"]);
    expect(sent().map((b) => b.seq)).toEqual([1, 2, 3, 4, 5]);
    expect(h.result.current.unsaved).toBe(true);
    saveExamDraft.mockImplementation(ok);
    await wait(10_000);
    expect(h.result.current.state).toBe("saved");
    await wait(30_000);
    expect(saveExamDraft).toHaveBeenCalledTimes(calls + 1);
    // The next failure starts the backoff over.
    saveExamDraft.mockImplementationOnce(offline);
    h.type("ab");
    await wait(5000);
    expect(h.result.current.state).toBe("saved");
    expect(saveExamDraft).toHaveBeenCalledTimes(calls + 3);
  });

  it("keeps a text refused because the test is paused and saves it on flush", async () => {
    const onClosed = vi.fn();
    saveExamDraft.mockImplementationOnce(() => refused(409, "paused"));
    const h = setup({ onClosed });
    h.type("a");
    await wait(3000);
    expect(h.result.current.state).toBe("retrying");
    expect(h.result.current.unsaved).toBe(true);
    h.set({ enabled: false });
    await wait(60_000);
    expect(saveExamDraft).toHaveBeenCalledTimes(1);
    expect(await h.flush()).toBe(true);
    expect(sent()[1]).toEqual({ exerciseId: 11, text: "a", seq: 2 });
    expect(h.result.current.state).toBe("saved");
    expect(onClosed).not.toHaveBeenCalled();
  });

  it("flush resolves false when the save fails", async () => {
    saveExamDraft.mockImplementation(offline);
    const h = setup();
    h.type("a");
    expect(await h.flush()).toBe(false);
  });

  it("sends nothing on its own while disabled, then saves once enabled", async () => {
    const h = setup();
    h.type("a");
    h.set({ enabled: false });
    await act(async () => hide());
    await wait(10_000);
    expect(saveExamDraft).not.toHaveBeenCalled();
    h.set({ enabled: true });
    await wait(3000);
    expect(sent()).toEqual([{ exerciseId: 11, text: "a", seq: 1 }]);
  });

  it("takes the first text seen once enabled as the starting point", async () => {
    const h = setup({ enabled: false });
    h.set({ text: "Repris", enabled: true });
    await wait(10_000);
    expect(saveExamDraft).not.toHaveBeenCalled();
  });

  it("ignores a reply older than the latest sent", async () => {
    const first = held();
    const second = held();
    saveExamDraft.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const h = setup();
    h.type("a");
    await wait(3000);
    h.type("ab");
    await wait(3000);
    await act(async () => second.resolve({ data: { saved_seq: 2 } }));
    expect(h.result.current.state).toBe("saved");
    await act(async () => first.reject(new Error("late")));
    expect(h.result.current.state).toBe("saved");
    await wait(30_000);
    expect(saveExamDraft).toHaveBeenCalledTimes(2);
  });

  it("does not count an older success as saving the newer text", async () => {
    const first = held();
    const second = held();
    saveExamDraft.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const h = setup();
    h.type("a");
    await wait(3000);
    h.type("ab");
    await wait(3000);
    await act(async () => first.resolve({ data: { saved_seq: 1 } }));
    expect(h.result.current.state).toBe("saving");
    expect(h.result.current.unsaved).toBe(true);
    await act(async () => second.resolve({ data: { saved_seq: 2 } }));
    expect(h.result.current.unsaved).toBe(false);
  });

  it("sends again above a seq the server already holds", async () => {
    saveExamDraft.mockResolvedValueOnce({ data: { saved_seq: 9 } });
    const h = setup();
    h.type("a");
    await wait(3000);
    expect(h.result.current.unsaved).toBe(true);
    await wait(2000);
    expect(sent()[1]).toEqual({ exerciseId: 11, text: "a", seq: 10 });
    expect(h.result.current.state).toBe("saved");
  });

  it.each(["completed", "deadline_passed"])("stops on 409 %s and reports it once", async (code) => {
    const onClosed = vi.fn();
    saveExamDraft.mockImplementation(() => refused(409, code));
    const h = setup({ onClosed });
    h.type("a");
    await wait(3000);
    expect(onClosed).toHaveBeenCalledTimes(1);
    expect(onClosed).toHaveBeenCalledWith(code);
    expect(h.result.current.state).toBe("idle");
    h.type("ab");
    await wait(60_000);
    expect(await h.flush()).toBe(false);
    await act(async () => hide());
    expect(saveExamDraft).toHaveBeenCalledTimes(1);
    expect(onClosed).toHaveBeenCalledTimes(1);
  });

  it("sends what is unsaved when it unmounts, and retries no more", async () => {
    saveExamDraft.mockImplementation(offline);
    const h = setup();
    h.type("a");
    await act(async () => h.unmount());
    expect(sent()).toEqual([{ exerciseId: 11, text: "a", seq: 1 }]);
    await wait(60_000);
    expect(saveExamDraft).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
