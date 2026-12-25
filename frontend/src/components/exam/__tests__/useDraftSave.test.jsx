import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

vi.mock("../../../api/examPrep", () => ({ saveExamDraft: vi.fn(), saveExamDraftOnHide: vi.fn() }));

import { saveExamDraft, saveExamDraftOnHide } from "../../../api/examPrep";
import { useDraftSave } from "../useDraftSave";

const ok = (_session, { seq }) => Promise.resolve({ data: { saved_seq: seq, stored: true } });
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
const sentOnHide = () => saveExamDraftOnHide.mock.calls.map(([, body]) => body);

function hide() {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("useDraftSave", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    saveExamDraft.mockReset().mockImplementation(ok);
    saveExamDraftOnHide.mockReset().mockImplementation(ok);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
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

  it("saves at least every 15 s while the typing never pauses", async () => {
    const h = setup();
    let typed = "";
    const typeFor = async (seconds) => {
      for (let i = 0; i < seconds; i += 1) {
        typed += "a";
        h.type(typed);
        await wait(1000);
      }
    };
    await typeFor(14);
    expect(saveExamDraft).not.toHaveBeenCalled();
    await typeFor(1);
    expect(sent()).toEqual([{ exerciseId: 11, text: "a".repeat(15), seq: 1 }]);
    await typeFor(15);
    expect(sent()[1]).toEqual({ exerciseId: 11, text: "a".repeat(30), seq: 2 });
    await typeFor(10);
    expect(saveExamDraft).toHaveBeenCalledTimes(2);
    // Then the usual 3 s after the last change, and nothing more.
    await wait(30_000);
    expect(sent()[2]).toEqual({ exerciseId: 11, text: "a".repeat(40), seq: 3 });
    expect(saveExamDraft).toHaveBeenCalledTimes(3);
  });

  it("does not send twice when the 3 s and the 15 s run out together", async () => {
    saveExamDraft.mockReturnValue(held().promise);
    const h = setup();
    for (let i = 1; i <= 13; i += 1) {
      h.type("a".repeat(i));
      await wait(1000);
    }
    // The last change, at 12 s, is due at 15 s, as is the first one.
    await wait(10_000);
    expect(sent()).toEqual([{ exerciseId: 11, text: "a".repeat(13), seq: 1 }]);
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

  it("saves with a request that outlives the page when the page is hidden", async () => {
    const h = setup();
    h.type("a");
    await act(async () => hide());
    expect(sentOnHide()).toEqual([{ exerciseId: 11, text: "a", seq: 1 }]);
    expect(saveExamDraftOnHide.mock.calls[0][0]).toBe(7);
    expect(saveExamDraft).not.toHaveBeenCalled();
    expect(h.result.current.state).toBe("saved");
    // Later saves take the usual way.
    h.type("ab");
    await wait(3000);
    expect(sent()).toEqual([{ exerciseId: 11, text: "ab", seq: 2 }]);
  });

  it("sends again on hide a save on its way by the usual request", async () => {
    const usual = held();
    saveExamDraft.mockReturnValueOnce(usual.promise);
    const h = setup();
    h.type("a");
    await wait(3000);
    await act(async () => hide());
    expect(sentOnHide()).toEqual([{ exerciseId: 11, text: "a", seq: 2 }]);
    expect(h.result.current.state).toBe("saved");
    // A second hide waits for the one on its way.
    await act(async () => hide());
    expect(saveExamDraftOnHide).toHaveBeenCalledTimes(1);
  });

  it("a hide save that fails is retried the usual way", async () => {
    saveExamDraftOnHide.mockImplementation(offline);
    const h = setup();
    h.type("a");
    await act(async () => hide());
    expect(h.result.current.state).toBe("retrying");
    await wait(2000);
    expect(sent()).toEqual([{ exerciseId: 11, text: "a", seq: 2 }]);
    expect(h.result.current.state).toBe("saved");
  });

  it("a hide save that hangs gives up after 15 s, so a later flush is not held", async () => {
    // The real keepalive request, over a connection that never answers.
    const { postKeepalive } = await vi.importActual("../../../api/client");
    const hung = (_url, { signal }) =>
      new Promise((_, reject) => {
        signal?.addEventListener("abort", () => reject(new DOMException("The operation was aborted.", "AbortError")));
      });
    vi.stubGlobal("fetch", vi.fn(hung));
    saveExamDraftOnHide.mockImplementation((_session, body) => postKeepalive("/draft/", body));
    const h = setup();
    h.type("a");
    await act(async () => hide());
    let done = "waiting";
    act(() => {
      h.result.current.flush().then((saved) => {
        done = saved;
      });
    });
    await wait(15_000);
    expect(done).toBe(false);
    // The usual retry then saves it.
    await wait(2000);
    expect(sent()).toEqual([{ exerciseId: 11, text: "a", seq: 2 }]);
    expect(h.result.current.state).toBe("saved");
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

  it("says when every unsaved text was refused only because the test is paused", async () => {
    saveExamDraft.mockImplementationOnce(() => refused(409, "paused"));
    const h = setup();
    expect(h.result.current.heldByPause()).toBe(false);
    h.type("a");
    expect(await h.flush()).toBe(false);
    expect(h.result.current.heldByPause()).toBe(true);
    // Another failure is not the pause's doing.
    saveExamDraft.mockImplementationOnce(offline);
    expect(await h.flush()).toBe(false);
    expect(h.result.current.heldByPause()).toBe(false);
    expect(await h.flush()).toBe(true);
    expect(h.result.current.heldByPause()).toBe(false);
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
    expect(saveExamDraftOnHide).not.toHaveBeenCalled();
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

  it("a save refused with an equal seq stays unsaved and is sent again above it", async () => {
    // An old page's in-flight save took this seq first: this text was not kept.
    saveExamDraft.mockResolvedValueOnce({ data: { saved_seq: 1, stored: false } });
    const h = setup();
    h.type("a");
    await wait(3000);
    expect(h.result.current.unsaved).toBe(true);
    expect(h.result.current.state).toBe("retrying");
    await wait(2000);
    expect(sent()).toEqual([
      { exerciseId: 11, text: "a", seq: 1 },
      { exerciseId: 11, text: "a", seq: 2 },
    ]);
    expect(h.result.current.state).toBe("saved");
    expect(h.result.current.unsaved).toBe(false);
  });

  it("judges a refusal by the send's own seq, not a later one", async () => {
    const first = held();
    saveExamDraft.mockReturnValueOnce(first.promise);
    const h = setup();
    h.type("a");
    await wait(3000);
    h.set({ exerciseId: 12, text: "" });
    h.type("b");
    await wait(3000);
    expect(sent()[1]).toEqual({ exerciseId: 12, text: "b", seq: 2 });
    // Task 12 went out with seq 2; task 11's reply holds a stored seq 1 not its own.
    await act(async () => first.resolve({ data: { saved_seq: 1, stored: false } }));
    expect(h.result.current.unsaved).toBe(true);
    await wait(2000);
    expect(sent()[2]).toEqual({ exerciseId: 11, text: "a", seq: 3 });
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

  describe("with onStale, never over a text of another page", () => {
    // The server: a save is taken only above the seq it holds.
    let server;
    beforeEach(() => {
      server = { text: "OLD", seq: 4 };
      saveExamDraft.mockImplementation(async (_, { text, seq }) => {
        if (seq <= server.seq) return { data: { saved_seq: server.seq, stored: false } };
        server = { text, seq };
        return { data: { saved_seq: seq, stored: true } };
      });
      saveExamDraftOnHide.mockImplementation((...args) => saveExamDraft(...args));
    });
    const elsewhere = (text) => (server = { text, seq: server.seq + 1 });
    const stale = (onStale = vi.fn()) => ({ onStale, ...setup({ text: "OLD", initialSeq: 4, onStale }) });

    it("asks what to do and keeps the server's text, however often it tries", async () => {
      const h = stale();
      elsewhere("PHONE");
      h.type("OLD.");
      await wait(3000);
      expect(h.onStale).toHaveBeenCalledTimes(1);
      await wait(60_000);
      expect(await h.flush()).toBe(false);
      expect(server.text).toBe("PHONE");
      expect(h.result.current.unsaved).toBe(true);
    });

    it("keeps it after saves that never arrived", async () => {
      const h = stale();
      elsewhere("PHONE");
      const online = saveExamDraft.getMockImplementation();
      saveExamDraft.mockImplementation(offline);
      h.type("OLD.");
      await wait(30_000);
      saveExamDraft.mockImplementation(online);
      await wait(10_000);
      expect(h.onStale).toHaveBeenCalled();
      expect(server.text).toBe("PHONE");
    });

    it("keeps it when the learner types while a save is on its way", async () => {
      const h = stale();
      const online = saveExamDraft.getMockImplementation();
      const first = held();
      saveExamDraft.mockReturnValueOnce(first.promise);
      h.type("OLD.");
      await wait(3000);
      elsewhere("PHONE");
      h.type("OLD..");
      await wait(3000);
      // One save at a time: the second waits for the first one's answer.
      expect(saveExamDraft).toHaveBeenCalledTimes(1);
      await act(async () => first.resolve(await online(7, { text: "OLD.", seq: 5 })));
      await wait(20_000);
      expect(server.text).toBe("PHONE");
      expect(h.onStale).toHaveBeenCalled();
    });

    it("sends what was typed meanwhile once a save has arrived", async () => {
      const h = stale();
      const first = held();
      saveExamDraft.mockReturnValueOnce(first.promise);
      h.type("a");
      await wait(3000);
      h.type("ab");
      await wait(3000);
      server = { text: "a", seq: 5 };
      await act(async () => first.resolve({ data: { saved_seq: 5, stored: true } }));
      await wait(0);
      expect(server).toEqual({ text: "ab", seq: 6 });
      expect(h.result.current.state).toBe("saved");
      expect(h.onStale).not.toHaveBeenCalled();
    });

    it("knows its own text when the answer to a save got lost", async () => {
      const online = saveExamDraft.getMockImplementation();
      const found = [];
      let h;
      const onStale = vi.fn(async () => {
        found.push(h.result.current.compare(server));
        await h.result.current.settle({ seq: server.seq, saved: server.text, text: "ab" });
      });
      h = stale(onStale);
      saveExamDraft.mockImplementationOnce(async (...args) => {
        await online(...args);
        throw new Error("timeout");
      });
      h.type("a");
      await wait(3000);
      h.type("ab");
      await wait(3000);
      expect(found).toEqual(["own"]);
      expect(server).toEqual({ text: "ab", seq: 6 });
      expect(h.result.current.unsaved).toBe(false);
    });

    it("tells a text of another page from what it has seen", () => {
      const { result } = stale();
      expect(result.current.compare({ text: "OLD", seq: 4 })).toBe("same");
      expect(result.current.compare({ text: "earlier", seq: 3 })).toBe("same");
      expect(result.current.compare({ text: "OLD", seq: 5 })).toBe("own");
      expect(result.current.compare({ text: "PHONE", seq: 5 })).toBe("other");
    });

    it("saves the text the learner keeps, or takes the other one without a save", async () => {
      const h = stale();
      elsewhere("PHONE");
      h.type("OLD.");
      await wait(3000);
      await act(() => h.result.current.settle({ seq: 5, saved: "PHONE", text: "OLD." }));
      expect(server).toEqual({ text: "OLD.", seq: 6 });
      expect(h.result.current.unsaved).toBe(false);

      elsewhere("PHONE 2");
      h.type("OLD..");
      await wait(3000);
      const calls = saveExamDraft.mock.calls.length;
      await act(() => h.result.current.settle({ seq: 7, saved: "PHONE 2", text: "PHONE 2" }));
      h.type("PHONE 2");
      await wait(30_000);
      expect(saveExamDraft).toHaveBeenCalledTimes(calls);
      expect(h.result.current.unsaved).toBe(false);
      h.type("PHONE 2.");
      await wait(3000);
      expect(server).toEqual({ text: "PHONE 2.", seq: 8 });
    });

    it("waits for the answer before flush says it is not saved", async () => {
      let answered = false;
      const h = stale(vi.fn(async () => {
        await Promise.resolve();
        answered = true;
      }));
      elsewhere("PHONE");
      h.type("OLD.");
      expect(await h.flush()).toBe(false);
      expect(answered).toBe(true);
    });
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
    expect(saveExamDraftOnHide).not.toHaveBeenCalled();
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
