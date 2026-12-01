import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "../../i18n";

const api = vi.hoisted(() => ({ getTopic: vi.fn(), getTopicProgress: vi.fn() }));
vi.mock("../../api/content", () => ({ getTopic: api.getTopic }));
vi.mock("../../api/progress", () => ({ getTopicProgress: api.getTopicProgress }));

import TopicDetail from "../TopicDetail";

const TOPIC = {
  id: 2,
  name_fr: "Les repas",
  name_en: "Meals",
  description: "Words for eating well.",
  icon: "🍽",
  lessons: [
    { id: 11, title: "At the table", type: "vocab", description: "LESSON-DESC-1" },
    { id: 12, title: "Partitive articles", type: "grammar", description: "LESSON-DESC-2" },
    { id: 13, title: "A menu", type: "text", description: "LESSON-DESC-3" },
  ],
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/topics/2"]}>
      <Routes>
        <Route path="/topics/:id" element={<TopicDetail />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.getTopic.mockResolvedValue({ data: structuredClone(TOPIC) });
  api.getTopicProgress.mockResolvedValue({ data: { completed_lesson_ids: [11, 13] } });
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("TopicDetail", () => {
  it("shows the French name as the title, the English beneath and the description", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { level: 1, name: "Les repas" })).toBeInTheDocument();
    expect(screen.getByText("Meals")).toBeInTheDocument();
    expect(screen.getByText("Words for eating well.")).toBeInTheDocument();
    expect(screen.queryByText("🍽")).not.toBeInTheDocument();
  });

  it("does not repeat the name when both are equal", async () => {
    api.getTopic.mockResolvedValue({ data: { ...TOPIC, name_fr: "Food", name_en: "Food" } });
    renderPage();
    await screen.findByRole("heading", { level: 1, name: "Food" });
    expect(screen.getAllByText("Food")).toHaveLength(1);
  });

  it("draws a band in the topic's cover colour at the top of the sheet", async () => {
    renderPage();
    await screen.findByRole("heading", { level: 1 });
    // coverColor(2) is "brick"
    expect(screen.getByTestId("topic-band")).toHaveClass("bg-(--nb-brick)");
  });

  it("notes how many lessons are done beside the title", async () => {
    renderPage();
    expect(await screen.findByText("2 of 3 lessons done")).toBeInTheDocument();
  });

  it("notes the lesson count when none is done, and nothing when progress failed", async () => {
    api.getTopicProgress.mockResolvedValue({ data: { completed_lesson_ids: [] } });
    const { unmount } = renderPage();
    expect(await screen.findByText("3 lessons")).toBeInTheDocument();
    expect(screen.queryByText(/of 3/)).not.toBeInTheDocument();
    unmount();
    api.getTopicProgress.mockRejectedValue(new Error("boom"));
    renderPage();
    await screen.findByRole("list", { name: /lessons/i });
    expect(screen.queryByText("3 lessons")).not.toBeInTheDocument();
  });

  it("lists the lessons in order as links with type and ticks, without descriptions", async () => {
    renderPage();
    const list = await screen.findByRole("list", { name: /lessons/i });
    const links = within(list).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(["/lesson/11", "/lesson/12", "/lesson/13"]);
    expect(links[0]).toHaveTextContent("At the table");
    expect(links[0]).toHaveTextContent("Vocabulary");
    expect(links[1]).toHaveTextContent("Grammar");
    expect(links[2]).toHaveTextContent("Text");
    expect(links[0]).toHaveTextContent(/done/i);
    expect(links[1]).not.toHaveTextContent(/done/i);
    expect(links[2]).toHaveTextContent(/done/i);
    expect(screen.queryByText(/LESSON-DESC/)).not.toBeInTheDocument();
  });

  it("lets a lesson title wrap instead of truncating", async () => {
    renderPage();
    await screen.findByRole("list", { name: /lessons/i });
    for (const title of screen.getAllByTestId("lesson-title")) expect(title).not.toHaveClass("truncate");
  });

  it("still lists the lessons when the progress request fails, without note or ticks", async () => {
    api.getTopicProgress.mockRejectedValue(new Error("boom"));
    renderPage();
    const list = await screen.findByRole("list", { name: /lessons/i });
    expect(within(list).getAllByRole("link")).toHaveLength(3);
    expect(screen.queryByText(/lessons done/)).not.toBeInTheDocument();
    expect(screen.queryByText(/^done$/i)).not.toBeInTheDocument();
  });

  it("shows a message and Retry when the topic request fails, and retries", async () => {
    api.getTopic.mockRejectedValueOnce(new Error("boom"));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent(/could not load/i);
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Les repas" })).toBeInTheDocument();
  });

  it("says so when the topic has no lessons, with no note", async () => {
    api.getTopic.mockResolvedValue({ data: { ...TOPIC, lessons: [] } });
    renderPage();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.getByText(/no lessons yet/i)).toBeInTheDocument();
    expect(screen.queryByText(/lessons done/)).not.toBeInTheDocument();
  });

  it("is in French when the language is French", async () => {
    await i18n.changeLanguage("fr");
    renderPage();
    expect(await screen.findByText("2 sur 3 leçons terminées")).toBeInTheDocument();
  });
});
