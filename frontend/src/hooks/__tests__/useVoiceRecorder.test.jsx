import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import useVoiceRecorder from "../useVoiceRecorder";

// No microphone in tests: a recorder that records what is asked of it.
const recorders = [];
class FakeRecorder {
  constructor(stream, options) {
    this.stream = stream;
    this.options = options;
    this.state = "inactive";
    this.stop = vi.fn(() => {
      this.state = "inactive";
      this.ondataavailable?.({ data: new Blob(["x"]) });
      this.onstop?.();
    });
    recorders.push(this);
  }
  start() {
    this.state = "recording";
  }
}

let track;
let getUserMedia;

beforeEach(() => {
  recorders.length = 0;
  track = { stop: vi.fn() };
  getUserMedia = vi.fn(() => Promise.resolve({ getTracks: () => [track] }));
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia }, configurable: true });
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete navigator.mediaDevices;
});

describe("useVoiceRecorder", () => {
  it("records, and stop resolves the recording and turns the microphone off", async () => {
    const { result } = renderHook(() => useVoiceRecorder());
    await act(() => result.current.startRecording());
    expect(result.current.isRecording).toBe(true);
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true });
    let blob;
    await act(async () => {
      blob = await result.current.stopRecording();
    });
    expect(blob).toBeInstanceOf(Blob);
    expect(track.stop).toHaveBeenCalled();
    expect(result.current.isRecording).toBe(false);
  });

  it("leaving while recording stops the recorder and the microphone", async () => {
    const { result, unmount } = renderHook(() => useVoiceRecorder());
    await act(() => result.current.startRecording());
    const recorder = recorders[0];
    const onstop = vi.fn();
    // Whatever stop would have resolved is not resolved after leaving.
    recorder.onstop = onstop;
    unmount();
    expect(recorder.stop).toHaveBeenCalledTimes(1);
    expect(recorder.state).toBe("inactive");
    expect(track.stop).toHaveBeenCalled();
    expect(onstop).not.toHaveBeenCalled();
  });

  it("leaving before the microphone answers turns it off when it does, and starts nothing", async () => {
    let grant;
    getUserMedia.mockReturnValueOnce(
      new Promise((resolve) => {
        grant = resolve;
      }),
    );
    const { result, unmount } = renderHook(() => useVoiceRecorder());
    let started;
    act(() => {
      started = result.current.startRecording();
    });
    unmount();
    grant({ getTracks: () => [track] });
    await started;
    await waitFor(() => expect(track.stop).toHaveBeenCalled());
    expect(recorders).toHaveLength(0);
  });

  it("a refused microphone rejects, as before", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    getUserMedia.mockRejectedValueOnce(Object.assign(new Error("no"), { name: "NotAllowedError" }));
    const { result } = renderHook(() => useVoiceRecorder());
    await expect(act(() => result.current.startRecording())).rejects.toMatchObject({ name: "NotAllowedError" });
    expect(result.current.isRecording).toBe(false);
    vi.restoreAllMocks();
  });

  it("leaving without recording stops nothing", () => {
    const { unmount } = renderHook(() => useVoiceRecorder());
    unmount();
    expect(getUserMedia).not.toHaveBeenCalled();
    expect(track.stop).not.toHaveBeenCalled();
  });
});

// A browser that records only some formats, as Safari does with audio/mp4.
function supporting(...types) {
  class Some extends FakeRecorder {
    static isTypeSupported = (type) => types.includes(type);
    constructor(stream, options) {
      if (options?.mimeType && !types.includes(options.mimeType)) {
        throw Object.assign(new Error("unsupported"), { name: "NotSupportedError" });
      }
      super(stream, options);
      this.mimeType = options?.mimeType ?? "";
    }
  }
  vi.stubGlobal("MediaRecorder", Some);
}

async function record() {
  const { result } = renderHook(() => useVoiceRecorder());
  await act(() => result.current.startRecording());
  let blob;
  await act(async () => {
    blob = await result.current.stopRecording();
  });
  return blob;
}

describe("useVoiceRecorder formats", () => {
  it.each([
    [["audio/webm;codecs=opus", "audio/webm", "audio/mp4"], "audio/webm;codecs=opus"],
    [["audio/mp4"], "audio/mp4"],
    [["audio/aac"], "audio/aac"],
    [["audio/ogg;codecs=opus"], "audio/ogg;codecs=opus"],
  ])("with %j records %s and says so on the blob", async (types, chosen) => {
    supporting(...types);
    const blob = await record();
    expect(recorders[0].options).toEqual({ mimeType: chosen });
    expect(blob.type).toBe(chosen);
  });

  it("with nothing from the list leaves the choice to the browser and keeps its type", async () => {
    class Own extends FakeRecorder {
      static isTypeSupported = () => false;
      constructor(stream, options) {
        super(stream, options);
        this.mimeType = "audio/x-own";
      }
    }
    vi.stubGlobal("MediaRecorder", Own);
    const blob = await record();
    expect(recorders[0].options).toBeUndefined();
    expect(blob.type).toBe("audio/x-own");
  });

  it("turns the microphone off when the recorder cannot be made", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "MediaRecorder",
      class {
        constructor() {
          throw new Error("nope");
        }
      },
    );
    const { result } = renderHook(() => useVoiceRecorder());
    await expect(act(() => result.current.startRecording())).rejects.toThrow("nope");
    expect(track.stop).toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

// As a browser does it: stop() makes the recorder inactive at once, and the
// data and stop events come later.
class LaterRecorder extends FakeRecorder {
  constructor(stream, options) {
    super(stream, options);
    this.stop = vi.fn(() => {
      this.state = "inactive";
    });
  }
  deliver() {
    this.ondataavailable?.({ data: new Blob(["x"]) });
    this.onstop?.();
  }
}

describe("useVoiceRecorder stop events that come later", () => {
  beforeEach(() => vi.stubGlobal("MediaRecorder", LaterRecorder));

  async function start(options) {
    const hook = renderHook(() => useVoiceRecorder(options));
    await act(() => hook.result.current.startRecording());
    return { ...hook, recorder: recorders[0] };
  }

  it("a second stop before the events gets null, never an empty recording", async () => {
    const { result, recorder } = await start();
    let first;
    let second;
    await act(async () => {
      first = result.current.stopRecording();
      second = result.current.stopRecording();
      expect(await second).toBeNull();
      recorder.deliver();
      await first;
    });
    expect((await first).size).toBe(1);
    expect(recorder.stop).toHaveBeenCalledTimes(1);
    expect(result.current.isRecording).toBe(false);
  });

  it("a recorder that stopped by itself keeps the recording for the next stop", async () => {
    const { result, recorder } = await start();
    act(() => {
      recorder.state = "inactive";
      recorder.deliver();
    });
    expect(track.stop).toHaveBeenCalled();
    let blob;
    await act(async () => {
      blob = await result.current.stopRecording();
    });
    expect(blob.size).toBe(1);
    expect(result.current.isRecording).toBe(false);
  });

  it("hands a recording that stopped by itself to onAutoStop, once", async () => {
    const onAutoStop = vi.fn();
    const { result, recorder } = await start({ onAutoStop });
    act(() => {
      recorder.state = "inactive";
      recorder.deliver();
    });
    expect(onAutoStop).toHaveBeenCalledTimes(1);
    expect(onAutoStop.mock.calls[0][0].size).toBe(1);
    expect(result.current.isRecording).toBe(false);
    await expect(result.current.stopRecording()).resolves.toBeNull();
  });

  it("does not call onAutoStop for a stop that was asked for", async () => {
    const onAutoStop = vi.fn();
    const { result, recorder } = await start({ onAutoStop });
    await act(async () => {
      const stopped = result.current.stopRecording();
      recorder.deliver();
      await stopped;
    });
    expect(onAutoStop).not.toHaveBeenCalled();
  });
});
