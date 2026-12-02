import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";

const authValue = { user: { username: "ada", target_language: "fr" } };
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authValue }));
vi.mock("../../api/core", () => ({ getToday: vi.fn() }));

import TodayWidget from "../core/TodayWidget";
import { getToday } from "../../api/core";

const data = (over = {}) => ({
  data: {
    id: 1,
    minutes: 6,
    article: { title: "Le marché du matin" },
    weather: { condition: "rain" },
    returning_mistakes: 2,
    answered: 0,
    total: 8,
    score: 0,
    ...over,
  },
});
const renderWidget = () =>
  render(
    <MemoryRouter>
      <TodayWidget />
    </MemoryRouter>,
  );

beforeEach(async () => {
  getToday.mockReset();
  authValue.user.target_language = "fr";
  await i18n.changeLanguage("en");
});

describe("TodayWidget", () => {
  it("shows minutes, title, returning mistakes and Start", async () => {
    getToday.mockResolvedValue(data());
    renderWidget();
    expect(await screen.findByText("Aujourd'hui")).toBeInTheDocument();
    expect(screen.getByText("6 minutes")).toBeInTheDocument();
    expect(screen.getByText("Le marché du matin")).toBeInTheDocument();
    expect(screen.getByText("Rain")).toBeInTheDocument();
    expect(screen.getByText("2 of your mistakes come back")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Start" })).toHaveAttribute("href", "/today");
  });

  it("reads the session without marking it opened", async () => {
    getToday.mockResolvedValue(data());
    renderWidget();
    await screen.findByText("Aujourd'hui");
    expect(getToday).toHaveBeenCalledTimes(1);
    expect(getToday).toHaveBeenCalledWith();
  });

  it("says nothing of mistakes when none come back", async () => {
    getToday.mockResolvedValue(data({ returning_mistakes: 0 }));
    renderWidget();
    await screen.findByText("Aujourd'hui");
    expect(screen.queryByText(/come back/)).not.toBeInTheDocument();
  });

  it("shows progress and score", async () => {
    getToday.mockResolvedValue(data({ answered: 3 }));
    const { unmount } = renderWidget();
    expect(await screen.findByText("3 of 8 answered")).toBeInTheDocument();
    unmount();
    getToday.mockResolvedValue(data({ answered: 8, score: 6 }));
    renderWidget();
    expect(await screen.findByText("8 of 8 answered, 6 right")).toBeInTheDocument();
  });

  it("renders nothing for learners of English or on error", async () => {
    authValue.user.target_language = "en";
    const first = renderWidget();
    expect(first.container).toBeEmptyDOMElement();
    expect(getToday).not.toHaveBeenCalled();
    first.unmount();

    authValue.user.target_language = "fr";
    getToday.mockRejectedValue(new Error("x"));
    const second = renderWidget();
    await vi.waitFor(() => expect(getToday).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(second.container).toBeEmptyDOMElement();
  });
});
