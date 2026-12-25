import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { holdSession } from "../../lib/heldSession";
import { useReopenedSession } from "../useReopenedSession";

const STARTED = { session_id: 9, items: [{ id: 1 }, { id: 2 }] };
const SERVER = { completed: false, session_id: 9, position: 1, items: [{ id: 1, answer: {} }, { id: 2 }] };
const load = vi.fn();
const show = () => renderHook(() => useReopenedSession("grammar", "9", load), { wrapper: StrictMode });

beforeEach(() => {
  sessionStorage.clear();
  load.mockReset().mockResolvedValue({ data: SERVER });
});

describe("useReopenedSession", () => {
  it("shows a session just started at once, without asking the server", async () => {
    holdSession("grammar", STARTED);
    const { result } = show();
    expect(result.current).toMatchObject({ status: "ready", data: STARTED });
    await act(async () => {});
    expect(result.current.data).toEqual(STARTED);
    expect(load).not.toHaveBeenCalled();
  });

  it("the start's copy is for that once: a reload, or a copy of the tab, asks the server", async () => {
    holdSession("grammar", STARTED);
    show().unmount();
    // A tab that is duplicated or restored comes with this storage.
    expect(sessionStorage).toHaveLength(0);
    const { result } = show();
    expect(result.current.status).toBe("loading");
    await waitFor(() => expect(result.current).toMatchObject({ status: "ready", data: SERVER }));
    expect(load).toHaveBeenCalledWith("9");
  });

  it("another session's copy stays", () => {
    holdSession("grammar", { ...STARTED, session_id: 10 });
    show();
    expect(sessionStorage.getItem("grammar_session_10")).not.toBeNull();
  });
});
