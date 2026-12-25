import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const client = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), post: vi.fn() }));
vi.mock("../../api/client", () => ({ default: client }));

import { AuthProvider, useAuth } from "../AuthContext";

// The first-paint script may set data-menu from the device's copy before the
// session is known. When there turns out to be no session, or it ends, the
// sign-in page must not keep the menu's room.
function Probe() {
  const { user, loading, bootFailed, logout } = useAuth();
  if (loading) return <p>booting</p>;
  return (
    <>
      <p>{user ? `signed in as ${user.username}` : bootFailed ? "boot failed" : "signed out"}</p>
      <button type="button" onClick={logout}>log out</button>
    </>
  );
}

const root = document.documentElement;
const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { response: { status, data: {} } });
const boot = () => render(<AuthProvider><Probe /></AuthProvider>);

describe("AuthContext and the menu's place on the root", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem("access_token", "a");
    localStorage.setItem("refresh_token", "r");
    localStorage.setItem("lingaru-tz-detected", "1");
    root.setAttribute("data-menu", "left");
    root.setAttribute("data-menu-side", "open");
  });

  it("clears it when the server refuses the session (an expired token)", async () => {
    client.get.mockRejectedValue(httpError(401));
    boot();
    await screen.findByText("signed out");
    expect(root).not.toHaveAttribute("data-menu");
    expect(root).not.toHaveAttribute("data-menu-side");
  });

  it("clears it when the session cannot be loaded at all", async () => {
    client.get.mockRejectedValue(new Error("offline"));
    boot();
    await screen.findByText("boot failed");
    expect(root).not.toHaveAttribute("data-menu");
  });

  it("clears it on logout", async () => {
    client.get.mockResolvedValue({ data: { username: "ada", timezone: "Asia/Tokyo" } });
    boot();
    await screen.findByText("signed in as ada");
    // The shell would have set it again for a signed-in learner.
    root.setAttribute("data-menu", "top");
    await userEvent.click(screen.getByRole("button", { name: "log out" }));
    expect(screen.getByText("signed out")).toBeInTheDocument();
    expect(root).not.toHaveAttribute("data-menu");
  });

  it("leaves it while the session loads well", async () => {
    client.get.mockResolvedValue({ data: { username: "ada", timezone: "Asia/Tokyo" } });
    boot();
    await screen.findByText("signed in as ada");
    expect(root).toHaveAttribute("data-menu", "left");
  });
});
