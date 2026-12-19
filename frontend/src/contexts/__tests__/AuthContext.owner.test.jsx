import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const client = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), post: vi.fn() }));
vi.mock("../../api/client", () => ({ default: client }));

import { AuthProvider, useAuth } from "../AuthContext";

/*
 * sessionStorage holds per-learner state (exam and grammar sessions, the
 * resume link). It records whose it is, so a different learner signing in
 * on the same tab starts clean, while the same learner signing back in after
 * the session expired keeps it.
 */
const OWNER = "lingaru:session-owner";
const EXAM = "exam_session_7";

function Probe() {
  const { user, login } = useAuth();
  return (
    <>
      <p>{user ? `signed in as ${user.username}` : "signed out"}</p>
      <button type="button" onClick={() => login("someone", "pw")}>sign in</button>
    </>
  );
}

const meAs = (id, username) => ({ data: { id, username, timezone: "Asia/Tokyo" } });

const signInAs = async (id, username) => {
  client.post.mockResolvedValue({ data: { access: "a", refresh: "r" } });
  client.get.mockResolvedValue(meAs(id, username));
  render(<AuthProvider><Probe /></AuthProvider>);
  await screen.findByText("signed out");
  await userEvent.click(screen.getByRole("button", { name: "sign in" }));
  await screen.findByText(`signed in as ${username}`);
};

describe("sessionStorage owner", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    client.get.mockReset();
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("lingaru-tz-detected", "1");
    sessionStorage.setItem(OWNER, "1");
    sessionStorage.setItem(EXAM, JSON.stringify({ session_id: 7 }));
  });

  it("keeps the learner's session storage when the same learner signs back in", async () => {
    await signInAs(1, "ada");
    expect(sessionStorage.getItem(EXAM)).not.toBeNull();
    expect(sessionStorage.getItem(OWNER)).toBe("1");
  });

  it("clears it when a different learner signs in on the same tab", async () => {
    await signInAs(2, "noor");
    expect(sessionStorage.getItem(EXAM)).toBeNull();
    expect(sessionStorage.getItem(OWNER)).toBe("2");
  });

  it("claims unowned session storage without clearing it", async () => {
    sessionStorage.removeItem(OWNER);
    await signInAs(2, "noor");
    expect(sessionStorage.getItem(EXAM)).not.toBeNull();
    expect(sessionStorage.getItem(OWNER)).toBe("2");
  });

  it("records the owner when the session is restored at boot, and clears another learner's", async () => {
    localStorage.setItem("access_token", "a");
    client.get.mockResolvedValue(meAs(2, "noor"));
    render(<AuthProvider><Probe /></AuthProvider>);
    await screen.findByText("signed in as noor");
    expect(sessionStorage.getItem(EXAM)).toBeNull();
    expect(sessionStorage.getItem(OWNER)).toBe("2");
  });
});
