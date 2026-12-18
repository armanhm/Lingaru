import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import i18n from "../../i18n";
import en from "../../locales/en.json";

const h = vi.hoisted(() => ({
  getSavedWords: vi.fn(),
  saveWordToFlashcards: vi.fn(),
}));
vi.mock("../../api/progress", () => ({
  getSavedWords: h.getSavedWords,
  saveWordToFlashcards: h.saveWordToFlashcards,
}));

import { useSaveWords } from "../useSaveWords";

const WORDS = ["la voiture", "le train"];
const CAR = { text: "la voiture", meaning: "the car" };
const TRAIN = { text: "le train", meaning: "the train" };
const SENTENCE = { sentence: "Camille prend la voiture." };

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function renderSave(props = {}) {
  return renderHook((p) => useSaveWords(p), {
    initialProps: { words: WORDS, source: "news", sourceId: 7, ...props },
  });
}

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage("en");
  h.getSavedWords.mockResolvedValue({ data: { saved: [] } });
  h.saveWordToFlashcards.mockResolvedValue({ data: { id: 3, saved: true, created: true } });
});

describe("useSaveWords", () => {
  it("asks once which words are saved and marks them done", async () => {
    h.getSavedWords.mockResolvedValue({ data: { saved: ["la voiture"] } });
    const { result, rerender } = renderSave();
    await waitFor(() => expect(result.current.saveAction(CAR).state).toBe("done"));
    expect(result.current.saveAction(CAR).label).toBe(en.reading.saved);
    expect(result.current.saveAction(TRAIN)).toMatchObject({ label: en.reading.saveToFlashcards, state: "ready" });
    expect(result.current.saveAction(TRAIN).note).toBeFalsy();
    // A new render with the same words (a new array) asks nothing more.
    rerender({ words: [...WORDS], source: "news", sourceId: 7 });
    expect(h.getSavedWords).toHaveBeenCalledTimes(1);
    expect(h.getSavedWords).toHaveBeenCalledWith(["la voiture", "le train"]);
  });

  it("asks nothing for a page with no words", () => {
    renderSave({ words: [] });
    expect(h.getSavedWords).not.toHaveBeenCalled();
  });

  it("saves with the sentence, the source and the id, then reads Saved", async () => {
    const { result } = renderSave();
    await waitFor(() => expect(h.getSavedWords).toHaveBeenCalled());
    await act(async () => {
      await result.current.saveAction(CAR).onClick(CAR, SENTENCE);
    });
    expect(h.saveWordToFlashcards).toHaveBeenCalledWith({
      word: "la voiture",
      meaning: "the car",
      example: "Camille prend la voiture.",
      source: "news",
      sourceId: 7,
    });
    expect(result.current.saveAction(CAR)).toMatchObject({ label: en.reading.saved, state: "done" });
    expect(result.current.saveAction(TRAIN).state).toBe("ready");
    // A tap on Saved sends nothing more.
    await act(async () => {
      await result.current.saveAction(CAR).onClick(CAR, SENTENCE);
    });
    expect(h.saveWordToFlashcards).toHaveBeenCalledTimes(1);
  });

  it("a second tap while saving sends nothing", async () => {
    const pending = deferred();
    h.saveWordToFlashcards.mockReturnValue(pending.promise);
    const { result } = renderSave();
    const first = result.current.saveAction(CAR);
    act(() => {
      first.onClick(CAR, SENTENCE);
      // The same tap again before React renders, then after.
      first.onClick(CAR, SENTENCE);
    });
    expect(result.current.saveAction(CAR)).toMatchObject({ label: en.reading.saveToFlashcards, state: "busy" });
    act(() => {
      result.current.saveAction(CAR).onClick(CAR, SENTENCE);
    });
    expect(h.saveWordToFlashcards).toHaveBeenCalledTimes(1);
    await act(async () => {
      pending.resolve({ data: { id: 3, saved: true, created: true } });
      await pending.promise;
    });
    expect(result.current.saveAction(CAR).state).toBe("done");
  });

  it("a failed save shows the note and can be tried again", async () => {
    h.saveWordToFlashcards.mockRejectedValueOnce(new Error("offline"));
    const { result } = renderSave();
    await act(async () => {
      await result.current.saveAction(CAR).onClick(CAR, SENTENCE);
    });
    expect(result.current.saveAction(CAR)).toMatchObject({
      label: en.reading.saveToFlashcards,
      state: "error",
      note: en.reading.saveFailed,
    });
    await act(async () => {
      await result.current.saveAction(CAR).onClick(CAR, SENTENCE);
    });
    expect(h.saveWordToFlashcards).toHaveBeenCalledTimes(2);
    expect(result.current.saveAction(CAR)).toMatchObject({ label: en.reading.saved, state: "done" });
    expect(result.current.saveAction(CAR).note).toBeFalsy();
  });

  it("a busy or failed word does not carry to another page", async () => {
    const pending = deferred();
    h.saveWordToFlashcards.mockRejectedValueOnce(new Error("offline")).mockReturnValueOnce(pending.promise);
    const { result, rerender } = renderSave();
    // On page 7: the car fails, the train is still saving.
    await act(async () => {
      await result.current.saveAction(CAR).onClick(CAR, SENTENCE);
    });
    act(() => {
      result.current.saveAction(TRAIN).onClick(TRAIN, SENTENCE);
    });
    expect(result.current.saveAction(CAR).state).toBe("error");
    expect(result.current.saveAction(TRAIN).state).toBe("busy");

    // Another page with the same words starts with every word ready.
    rerender({ words: WORDS, source: "lesson", sourceId: 12 });
    for (const item of [CAR, TRAIN]) {
      expect(result.current.saveAction(item)).toMatchObject({ label: en.reading.saveToFlashcards, state: "ready" });
      expect(result.current.saveAction(item).note).toBeFalsy();
    }
    // It asks which of its words are saved, and its own save of the train is
    // sent, though the first page's is still running.
    await waitFor(() => expect(h.getSavedWords).toHaveBeenCalledTimes(2));
    await act(async () => {
      await result.current.saveAction(CAR).onClick(CAR, SENTENCE);
    });
    expect(h.saveWordToFlashcards).toHaveBeenLastCalledWith(expect.objectContaining({ word: "la voiture", source: "lesson", sourceId: 12 }));
    expect(result.current.saveAction(CAR).state).toBe("done");

    // The first page's save of the train ending late changes nothing here.
    await act(async () => {
      pending.resolve({ data: { id: 3, saved: true, created: true } });
      await pending.promise;
    });
    expect(result.current.saveAction(TRAIN).state).toBe("ready");
  });

  it("a failed saved-list leaves every word ready", async () => {
    h.getSavedWords.mockRejectedValue(new Error("offline"));
    const { result } = renderSave();
    await waitFor(() => expect(h.getSavedWords).toHaveBeenCalledTimes(1));
    await act(async () => {});
    for (const item of [CAR, TRAIN]) {
      expect(result.current.saveAction(item)).toMatchObject({ label: en.reading.saveToFlashcards, state: "ready" });
      expect(result.current.saveAction(item).note).toBeFalsy();
    }
  });
});
