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
