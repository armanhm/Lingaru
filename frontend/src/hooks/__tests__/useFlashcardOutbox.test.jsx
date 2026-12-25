import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, renderHook, waitFor } from "@testing-library/react";

const auth = { user: null };
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../../api/progress", () => ({ submitSRSReview: vi.fn(), undoSRSReview: vi.fn() }));

import { submitSRSReview } from "../../api/progress";
import { useFlashcardOutbox, useSendFlashcardAnswers } from "../useFlashcardOutbox";

function Shell() {
  useSendFlashcardAnswers();
  return null;
}

const left = (id, ...cards) => localStorage.setItem(
  `lingaru:flashcard-answers:${id}`,
  JSON.stringify(cards.map((cardId) => ({ ref: `r${cardId}`, cardId, rating: "good", at: "2026-12-23T18:00:00.000Z" }))),
);

let id = 100;
beforeEach(() => {
  localStorage.clear();
  submitSRSReview.mockReset().mockResolvedValue({ data: {} });
  auth.user = { id: (id += 1) };
});

describe("useFlashcardOutbox", () => {
  it("the shell sends what an earlier visit left, dated, with nobody on the flashcards page", async () => {
    left(id, 4, 5);
    render(<Shell />);
    await waitFor(() => expect(submitSRSReview).toHaveBeenCalledTimes(2));
    expect(submitSRSReview.mock.calls[0][0]).toEqual({
      cardId: 4, rating: "good", ref: "r4", answeredAt: "2026-12-23T18:00:00.000Z",
    });
    await waitFor(() => expect(localStorage).toHaveLength(0));
  });

  it("never sends one learner's answers as another", async () => {
    left(id + 500, 4);
    render(<Shell />);
    await act(async () => {});
    expect(submitSRSReview).not.toHaveBeenCalled();
    expect(localStorage).toHaveLength(1);
  });

  it("waits while another learner is signed in from another tab, then sends as its own", async () => {
    const tokenOf = (owner) => `e30.${btoa(JSON.stringify({ user_id: String(owner) }))}.sig`;
    left(id, 4);
    localStorage.setItem("access_token", tokenOf(id + 500));
    render(<Shell />);
    await act(async () => {});
    expect(submitSRSReview).not.toHaveBeenCalled();
    expect(localStorage.getItem(`lingaru:flashcard-answers:${id}`)).not.toBeNull();
    localStorage.setItem("access_token", tokenOf(id));
    await act(async () => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(submitSRSReview).toHaveBeenCalledTimes(1));
  });

  it("sends nothing while nobody is signed in", async () => {
    left("me", 4);
    auth.user = null;
    render(<Shell />);
    await act(async () => {});
    expect(submitSRSReview).not.toHaveBeenCalled();
  });

  it("the shell and a page share one queue, and the page sees how many wait", async () => {
    submitSRSReview.mockRejectedValue(new Error("Network Error"));
    render(<Shell />);
    const { result } = renderHook(() => useFlashcardOutbox());
    act(() => { result.current.outbox.add({ cardId: 9, rating: "again" }); });
    await waitFor(() => expect(result.current.waiting).toBe(1));
    submitSRSReview.mockResolvedValue({ data: {} });
    act(() => { window.dispatchEvent(new Event("online")); });
    await waitFor(() => expect(result.current.waiting).toBe(0));
    const refs = submitSRSReview.mock.calls.map(([answer]) => answer.ref);
    expect(new Set(refs).size).toBe(1);
  });

  it("names answers without randomUUID, as on a page without https", async () => {
    const uuid = vi.spyOn(crypto, "randomUUID", "get").mockReturnValue(undefined);
    try {
      const { outbox } = renderHook(() => useFlashcardOutbox()).result.current;
      let first, second;
      act(() => {
        first = outbox.add({ cardId: 1, rating: "good" });
        second = outbox.add({ cardId: 2, rating: "good" });
      });
      expect(first).toMatch(/^[0-9a-f]{32}$/);
      expect(second).not.toBe(first);
    } finally {
      uuid.mockRestore();
    }
  });
});
