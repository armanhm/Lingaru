import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";

const client = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), post: vi.fn() }));
vi.mock("../../api/client", () => ({ default: client }));

import { AuthProvider, useAuth } from "../AuthContext";

function Probe() {
  const { user } = useAuth();
  return <p>{user ? `${user.username} ${user.timezone}` : "none"}</p>;
}

const me = (timezone) => ({ data: { username: "ada", target_language: "fr", timezone } });

function detected(zone) {
  vi.spyOn(Intl, "DateTimeFormat").mockImplementation(() => ({
    resolvedOptions: () => ({ timeZone: zone }),
  }));
}

describe("timezone detection", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem("access_token", "t");
    client.patch.mockResolvedValue({ data: {} });
  });
  afterEach(() => vi.restoreAllMocks());

  it("detects and saves the timezone once", async () => {
    detected("Asia/Tokyo");
    client.get.mockResolvedValue(me("Europe/Paris"));
    const { unmount } = render(<AuthProvider><Probe /></AuthProvider>);
    await screen.findByText(/^ada /);
    await waitFor(() => expect(client.patch).toHaveBeenCalledWith("/users/me/", { timezone: "Asia/Tokyo" }));
    expect(localStorage.getItem("lingaru-tz-detected")).toBeTruthy();
    expect(await screen.findByText("ada Asia/Tokyo")).toBeInTheDocument();
    unmount();
    client.patch.mockClear();
    render(<AuthProvider><Probe /></AuthProvider>);
    await screen.findByText(/^ada /);
    expect(client.patch).not.toHaveBeenCalled();
  });

  it("tries again on the next visit when the save fails", async () => {
    detected("Asia/Tokyo");
    client.get.mockResolvedValue(me("Europe/Paris"));
    client.patch.mockRejectedValueOnce(new Error("offline"));
    const { unmount } = render(<AuthProvider><Probe /></AuthProvider>);
    await screen.findByText(/^ada /);
    await waitFor(() => expect(client.patch).toHaveBeenCalledTimes(1));
    expect(localStorage.getItem("lingaru-tz-detected")).toBeNull();
    unmount();
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(client.patch).toHaveBeenCalledTimes(2));
    expect(await screen.findByText("ada Asia/Tokyo")).toBeInTheDocument();
    expect(localStorage.getItem("lingaru-tz-detected")).toBeTruthy();
  });

  it("marks a browser already in Paris as detected without saving", async () => {
    detected("Europe/Paris");
    client.get.mockResolvedValue(me("Europe/Paris"));
    render(<AuthProvider><Probe /></AuthProvider>);
    await screen.findByText("ada Europe/Paris");
    expect(client.patch).not.toHaveBeenCalled();
    expect(localStorage.getItem("lingaru-tz-detected")).toBeTruthy();
  });

  it("never overrides a chosen timezone", async () => {
    detected("Asia/Tokyo");
    client.get.mockResolvedValue(me("America/Toronto"));
    render(<AuthProvider><Probe /></AuthProvider>);
    await screen.findByText(/^ada /);
    expect(client.patch).not.toHaveBeenCalled();
  });

  it("does nothing for a logged-out visitor", async () => {
    localStorage.clear();
    detected("Asia/Tokyo");
    render(<AuthProvider><Probe /></AuthProvider>);
    await screen.findByText("none");
    expect(client.get).not.toHaveBeenCalled();
    expect(client.patch).not.toHaveBeenCalled();
  });
});
