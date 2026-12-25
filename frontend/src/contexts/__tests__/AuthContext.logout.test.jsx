import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const client = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), post: vi.fn() }));
vi.mock("../../api/client", () => ({ default: client }));

import { AuthProvider, useAuth } from "../AuthContext";
import { lastShown, remember } from "../../lib/lastShown";
import { keepDraft, readDraft } from "../../lib/sessionDrafts";
import { keepUnsent } from "../../lib/unsentChat";

function Probe() {
  const { user, logout, deleted, accountDeleted } = useAuth();
  return (
    <>
      <p>{user ? `signed in as ${user.username}` : "signed out"}</p>
      <button type="button" onClick={logout}>log out</button>
      <button type="button" onClick={accountDeleted}>delete</button>
      {deleted && <p>account deleted</p>}
    </>
  );
}

const signIn = async () => {
  render(<AuthProvider><Probe /></AuthProvider>);
  await screen.findByText("signed in as ada");
};

describe("AuthContext logout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("access_token", "a");
    localStorage.setItem("refresh_token", "r");
    localStorage.setItem("lingaru-tz-detected", "1");
    client.get.mockResolvedValue({ data: { username: "ada", timezone: "Asia/Tokyo" } });
  });
  afterEach(() => vi.restoreAllMocks());

  it("clears the learner's session storage (exam and grammar sessions, the resume link)", async () => {
    await signIn();
    sessionStorage.setItem("exam_session_7", JSON.stringify({ session_id: 7 }));
    sessionStorage.setItem("grammar_session_9", JSON.stringify({ session_id: 9 }));
    sessionStorage.setItem("lingaru:last-activity", JSON.stringify({ url: "/practice" }));
    await userEvent.click(screen.getByRole("button", { name: "log out" }));
    expect(screen.getByText("signed out")).toBeInTheDocument();
    expect(sessionStorage.length).toBe(0);
    expect(localStorage.getItem("access_token")).toBeNull();
    expect(localStorage.getItem("refresh_token")).toBeNull();
  });

  it("after a deletion nothing of the learner is left on the device, and the page knows why", async () => {
    client.get.mockResolvedValue({ data: { id: 7, username: "ada", timezone: "Asia/Tokyo" } });
    await signIn();
    localStorage.setItem("lingaru:flashcard-answers:7", "[]");
    localStorage.setItem("lingaru:unsent-chat:7", "[]");
    localStorage.setItem("word-of-day:ada:fr", "{}");
    localStorage.setItem("theme", "garden");
    await userEvent.click(screen.getByRole("button", { name: "delete" }));
    expect(screen.getByText("signed out")).toBeInTheDocument();
    expect(screen.getByText("account deleted")).toBeInTheDocument();
    expect(Object.keys(localStorage)).toEqual(["theme"]);
    // The note for the sign-in page, which says nothing of the learner.
    expect(Object.entries(sessionStorage)).toEqual([["lingaru:account-deleted", "1"]]);
  });

  it("drops the texts not yet sent, which live in memory only", async () => {
    await signIn();
    keepDraft(7, "w1", "Mon quartier");
    await userEvent.click(screen.getByRole("button", { name: "log out" }));
    expect(readDraft(7, "w1")).toBe("");
  });

  it("forgets the chat messages kept until they are answered", async () => {
    await signIn();
    localStorage.setItem("access_token", `h.${btoa(JSON.stringify({ user_id: 7 }))}.s`);
    keepUnsent({ place: "ask", text: "Mon quartier" });
    expect(localStorage.getItem("lingaru:unsent-chat:7")).toContain("Mon quartier");
    await userEvent.click(screen.getByRole("button", { name: "log out" }));
    expect(localStorage.getItem("lingaru:unsent-chat:7")).toBeNull();
  });

  it("as the app starts, unsent chat messages older than a day are taken off the device, of every learner", async () => {
    const HOUR = 3600 * 1000;
    const entry = (text, hours) => ({ id: text, place: "ask", text, at: Date.now() - hours * HOUR });
    localStorage.setItem("lingaru:unsent-chat:7", JSON.stringify([entry("ancien", 25), entry("récent", 1)]));
    localStorage.setItem("lingaru:unsent-chat:8", JSON.stringify([entry("d'une autre personne", 25)]));
    localStorage.setItem("lingaru:unsent-chat:9", "not a list");
    localStorage.removeItem("access_token"); // nobody signed in
    render(<AuthProvider><Probe /></AuthProvider>);
    expect(JSON.parse(localStorage.getItem("lingaru:unsent-chat:7")).map((e) => e.text)).toEqual(["récent"]);
    expect(localStorage.getItem("lingaru:unsent-chat:8")).toBeNull();
    expect(localStorage.getItem("lingaru:unsent-chat:9")).toBeNull();
  });

  it("forgets the numbers the first page showed, so the next learner's never start from them", async () => {
    await signIn();
    remember("ring", [12]);
    await userEvent.click(screen.getByRole("button", { name: "log out" }));
    expect(lastShown("ring")).toBeNull();
  });

  it("still signs out when session storage cannot be cleared", async () => {
    await signIn();
    vi.spyOn(Storage.prototype, "clear").mockImplementation(() => {
      throw new Error("storage unavailable");
    });
    await userEvent.click(screen.getByRole("button", { name: "log out" }));
    expect(screen.getByText("signed out")).toBeInTheDocument();
    expect(localStorage.getItem("access_token")).toBeNull();
    expect(localStorage.getItem("refresh_token")).toBeNull();
  });
});
