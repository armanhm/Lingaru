import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import en from "../../locales/en.json";

const authValue = {
  user: { username: "ada", email: "ada@example.com", target_language: "fr", city: "", timezone: "Europe/Paris" },
  refreshUser: vi.fn(() => Promise.resolve()),
};
const getInterests = vi.fn();
const toggleInterest = vi.fn();

vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authValue }));
vi.mock("../../contexts/SkyContext", () => ({ useSky: () => ({ phase: "day", weather: "clear", dark: false, theme: "sky", setTheme: vi.fn() }) }));
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("../../api/client", () => ({
  default: { patch: vi.fn(), get: vi.fn(() => Promise.resolve({ data: {} })), put: vi.fn() },
}));
vi.mock("../../api/core", () => ({
  getInterests: (...a) => getInterests(...a),
  toggleInterest: (...a) => toggleInterest(...a),
}));

import Settings from "../Settings";

const TOPICS = ["politics", "sports", "culture", "economy", "science", "tech", "society", "environ", "world"];
const body = (picked = []) => ({
  data: { set: picked.length > 0, topics: TOPICS.map((topic) => ({ topic, picked: picked.includes(topic), weight: 1 })) },
});
const renderPage = () =>
  render(
    <MemoryRouter>
      <Settings />
    </MemoryRouter>,
  );
const chip = (topic) => screen.findByRole("button", { name: en.today.topics[topic] });

describe("Settings interests", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    authValue.user.target_language = "fr";
    getInterests.mockResolvedValue(body(["culture"]));
  });

  it("shows picked topics", async () => {
    renderPage();
    expect(await chip("culture")).toHaveAttribute("aria-pressed", "true");
    expect(await chip("tech")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText(en.settings.interests.title)).toBeInTheDocument();
    expect(screen.getByText(en.settings.interests.hint)).toBeInTheDocument();
  });

  it("toggling calls patch and shows the result", async () => {
    toggleInterest.mockResolvedValue(body(["culture", "tech"]));
    const user = userEvent.setup();
    renderPage();
    const tech = await chip("tech");
    await user.click(tech);
    expect(toggleInterest).toHaveBeenCalledWith("tech", true);
    await waitFor(() => expect(tech).toHaveAttribute("aria-pressed", "true"));
    expect(tech).toHaveFocus();
  });

  it("ignores a second click while the first is out", async () => {
    let resolve;
    toggleInterest.mockReturnValue(new Promise((r) => (resolve = r)));
    const user = userEvent.setup();
    renderPage();
    await user.click(await chip("tech"));
    await user.click(await chip("world"));
    expect(toggleInterest).toHaveBeenCalledTimes(1);
    resolve(body(["culture", "tech"]));
  });

  it("failure reverts with an alert", async () => {
    toggleInterest.mockRejectedValue(new Error("boom"));
    const user = userEvent.setup();
    renderPage();
    const tech = await chip("tech");
    await user.click(tech);
    const alert = await screen.findByText(en.settings.interests.saveError);
    expect(alert).toHaveAttribute("role", "alert");
    expect(tech).toHaveAttribute("aria-pressed", "false");
    expect(tech).toHaveFocus();
  });

  it("offers a retry when loading fails", async () => {
    getInterests.mockRejectedValueOnce(new Error("down"));
    const user = userEvent.setup();
    renderPage();
    const alert = await screen.findByText(en.settings.interests.loadError);
    expect(alert).toHaveAttribute("role", "alert");
    await user.click(screen.getByRole("button", { name: en.settings.interests.retry }));
    expect(await chip("culture")).toHaveAttribute("aria-pressed", "true");
  });

  it("hidden for learners of English", async () => {
    authValue.user.target_language = "en";
    renderPage();
    expect(screen.queryByText(en.settings.interests.title)).not.toBeInTheDocument();
    expect(getInterests).not.toHaveBeenCalled();
  });
});
