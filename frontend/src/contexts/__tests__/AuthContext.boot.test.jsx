import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const client = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), post: vi.fn() }));
vi.mock("../../api/client", () => ({ default: client }));

import { AuthProvider, useAuth } from "../AuthContext";

function Probe() {
  const { user, loading, bootFailed, retryBoot } = useAuth();
  if (loading) return <p>booting</p>;
  return (
    <>
      <p>{user ? `signed in as ${user.username}` : bootFailed ? "boot failed" : "signed out"}</p>
      <button type="button" onClick={() => retryBoot()}>retry</button>
    </>
  );
}

const me = { data: { username: "ada", target_language: "fr", timezone: "Asia/Tokyo" } };
const httpError = (status) => Object.assign(new Error(`HTTP ${status}`), { response: { status, data: {} } });

const boot = () => render(<AuthProvider><Probe /></AuthProvider>);
const tokens = () => [localStorage.getItem("access_token"), localStorage.getItem("refresh_token")];

describe("AuthContext boot", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem("access_token", "a");
    localStorage.setItem("refresh_token", "r");
    localStorage.setItem("lingaru-tz-detected", "1");
  });

  it("signs the learner in when the profile loads", async () => {
    client.get.mockResolvedValue(me);
    boot();
    expect(await screen.findByText("signed in as ada")).toBeInTheDocument();
  });

  it("keeps both tokens when the network fails", async () => {
    client.get.mockRejectedValue(new Error("Network Error"));
    boot();
    expect(await screen.findByText("boot failed")).toBeInTheDocument();
    expect(tokens()).toEqual(["a", "r"]);
  });

  it("keeps both tokens when the server answers 500", async () => {
    client.get.mockRejectedValue(httpError(500));
    boot();
    expect(await screen.findByText("boot failed")).toBeInTheDocument();
    expect(tokens()).toEqual(["a", "r"]);
  });

  it.each([401, 403])("clears both tokens when the server refuses the session (%i)", async (status) => {
    client.get.mockRejectedValue(httpError(status));
    boot();
    expect(await screen.findByText("signed out")).toBeInTheDocument();
    expect(tokens()).toEqual([null, null]);
  });

  // Another tab signs someone in while this one still asks with the old tokens.
  const refusedAfterSignIn = (n) => async () => {
    localStorage.setItem("access_token", `a${n}`);
    localStorage.setItem("refresh_token", `r${n}`);
    throw httpError(401);
  };

  it("a refusal of the old tokens leaves a new sign-in alone, and loads that learner", async () => {
    client.get
      .mockImplementationOnce(refusedAfterSignIn(2))
      .mockResolvedValueOnce({ data: { ...me.data, username: "noor" } });
    boot();
    expect(await screen.findByText("signed in as noor")).toBeInTheDocument();
    expect(tokens()).toEqual(["a2", "r2"]);
  });

  it("loads again once only, and clears tokens that are refused themselves", async () => {
    client.get.mockImplementationOnce(refusedAfterSignIn(2)).mockRejectedValueOnce(httpError(401));
    boot();
    expect(await screen.findByText("signed out")).toBeInTheDocument();
    expect(tokens()).toEqual([null, null]);

    localStorage.setItem("access_token", "a");
    localStorage.setItem("refresh_token", "r");
    client.get.mockReset()
      .mockImplementationOnce(refusedAfterSignIn(3))
      .mockImplementationOnce(refusedAfterSignIn(4));
    await userEvent.click(screen.getByRole("button", { name: "retry" }));
    await waitFor(() => expect(client.get).toHaveBeenCalledTimes(2));
    expect(tokens()).toEqual(["a4", "r4"]);
  });

  it("tries again on retryBoot and signs in once the server answers", async () => {
    client.get.mockRejectedValueOnce(new Error("Network Error")).mockResolvedValueOnce(me);
    boot();
    await screen.findByText("boot failed");
    await userEvent.click(screen.getByRole("button", { name: "retry" }));
    expect(await screen.findByText("signed in as ada")).toBeInTheDocument();
    expect(client.get).toHaveBeenCalledTimes(2);
  });

  it("stays signed out without asking the server when there is no token", async () => {
    localStorage.clear();
    boot();
    expect(await screen.findByText("signed out")).toBeInTheDocument();
    await waitFor(() => expect(client.get).not.toHaveBeenCalled());
  });
});
