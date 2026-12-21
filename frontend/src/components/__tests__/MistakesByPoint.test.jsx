import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import userEvent from "@testing-library/user-event";
import { render, screen, waitFor, within } from "@testing-library/react";
import i18n from "../../i18n";
import MistakesByPoint from "../core/MistakesByPoint";
import { getMistakesByPoint } from "../../api/core";

vi.mock("../../api/core", () => ({ getMistakesByPoint: vi.fn() }));

const entry = (over = {}, point = {}) => ({
  point: { key: "word:maison", kind: "word", label_fr: "maison", label_en: "house", cefr_level: "A1", ...point },
  mistakes: 4,
  correct_since_last_mistake: 0,
  last_mistake: null,
  ...over,
});
const reply = (over = {}) => ({
  data: { days: 30, total_mistakes: 4, untagged_mistakes: 0, points: [entry()], ...over },
});

beforeEach(async () => {
  getMistakesByPoint.mockReset();
  getMistakesByPoint.mockResolvedValue(reply());
  await i18n.changeLanguage("en");
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("MistakesByPoint", () => {
  it("renders points with counts and labels", async () => {
    render(<MistakesByPoint />);
    expect(await screen.findByText("maison")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "By what it's about" })).toBeInTheDocument();
    expect(screen.getByText("Last 30 days")).toBeInTheDocument();
    expect(screen.getByText("house")).toBeInTheDocument();
    expect(screen.getByText("word")).toBeInTheDocument();
    expect(screen.getByText("4 mistakes")).toBeInTheDocument();
    expect(getMistakesByPoint).toHaveBeenCalledWith({ days: 30 });
  });

  it("lets the French label wrap instead of truncating", async () => {
    render(<MistakesByPoint />);
    const label = await screen.findByText("maison");
    expect(label.className).not.toMatch(/truncate|text-ellipsis|overflow-hidden/);
    expect(label.className).toMatch(/break-words/);
    expect(screen.getByText("4 mistakes").className).toMatch(/shrink-0/);
  });

  it("marks the French label with lang fr", async () => {
    render(<MistakesByPoint />);
    expect(await screen.findByText("maison")).toHaveAttribute("lang", "fr");
  });

  it("pluralises counts in both languages", async () => {
    getMistakesByPoint.mockResolvedValue(
      reply({
        untagged_mistakes: 1,
        points: [
          entry({ mistakes: 1, correct_since_last_mistake: 1 }),
          entry({ mistakes: 2, correct_since_last_mistake: 2 }, { key: "word:chat", label_fr: "chat", label_en: "cat" }),
        ],
      }),
    );
    const { unmount } = render(<MistakesByPoint />);
    expect(await screen.findByText("1 mistake")).toBeInTheDocument();
    expect(screen.getByText("2 mistakes")).toBeInTheDocument();
    expect(screen.getByText("right 1 time since")).toBeInTheDocument();
    expect(screen.getByText("right 2 times since")).toBeInTheDocument();
    expect(screen.getByText("1 mistake not linked to a topic yet")).toBeInTheDocument();
    unmount();

    await i18n.changeLanguage("fr");
    render(<MistakesByPoint />);
    expect(await screen.findByText("1 erreur")).toBeInTheDocument();
    expect(screen.getByText("2 erreurs")).toBeInTheDocument();
    expect(screen.getByText("juste 1 fois depuis")).toBeInTheDocument();
    expect(screen.getByText("juste 2 fois depuis")).toBeInTheDocument();
    expect(screen.getByText("1 erreur pas encore liée à un sujet")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Par sujet" })).toBeInTheDocument();
    expect(screen.getAllByText("mot")).toHaveLength(2);
  });

  it("shows the right-since note only when positive", async () => {
    getMistakesByPoint.mockResolvedValue(
      reply({
        points: [
          entry({ correct_since_last_mistake: 0 }),
          entry({ correct_since_last_mistake: 3 }, { key: "word:chat", label_fr: "chat", label_en: "cat" }),
        ],
      }),
    );
    render(<MistakesByPoint />);
    await screen.findByText("chat");
    expect(screen.getAllByText(/right \d+ times? since/)).toHaveLength(1);
    expect(screen.getByText("right 3 times since")).toBeInTheDocument();
  });

  it("shows the untagged line", async () => {
    getMistakesByPoint.mockResolvedValue(reply({ untagged_mistakes: 2 }));
    render(<MistakesByPoint />);
    expect(await screen.findByText("2 mistakes not linked to a topic yet")).toBeInTheDocument();
  });

  it("shows the empty state", async () => {
    getMistakesByPoint.mockResolvedValue(reply({ points: [], total_mistakes: 0 }));
    render(<MistakesByPoint />);
    expect(await screen.findByText("No mistakes in the last 30 days.")).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("shows a loading status first", async () => {
    render(<MistakesByPoint />);
    expect(within(screen.getByRole("status")).getByText("Loading the mistakes by topic…")).toBeInTheDocument();
    await screen.findByText("maison");
  });

  it("shows an error with Retry, and retry loads the list and focuses the heading", async () => {
    getMistakesByPoint.mockRejectedValueOnce(new Error("boom"));
    render(<MistakesByPoint />);
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not load the mistakes by topic.");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("maison")).toBeInTheDocument();
    const heading = screen.getByRole("heading", { name: "By what it's about" });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(heading).toHaveAttribute("tabindex", "-1");
  });
});
