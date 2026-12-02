import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import "../../i18n";
import { FrontPage, NEWS_TOPICS } from "./FrontPage";

const art = (id, extra = {}) => ({ id, title: `Titre ${id}`, summary: `Résumé ${id}`, topic: "culture", read_minutes: 4, seen: false, ...extra });
const make = (n) => Array.from({ length: n }, (_, i) => art(i + 1));

function renderPage(props = {}) {
  const p = {
    date: "2026-11-30",
    level: "B2",
    filters: { items: NEWS_TOPICS, active: "", onSelect: vi.fn() },
    articles: make(3),
    onGenerate: vi.fn(),
    generating: false,
    ...props,
  };
  render(<MemoryRouter><FrontPage {...p} /></MemoryRouter>);
  return p;
}

describe("FrontPage", () => {
  it("shows the masthead and the French date with the level", () => {
    renderPage();
    const h1 = screen.getByRole("heading", { level: 1, name: "Le Journal de Lingaru" });
    expect(h1).toHaveAttribute("lang", "fr");
    expect(screen.getByText(/lundi 30 novembre 2026/)).toHaveAttribute("lang", "fr");
    expect(screen.getByRole("button", { name: "Sport" })).toHaveAttribute("lang", "fr");
    expect(screen.getByText(/lundi 30 novembre 2026/)).toBeInTheDocument();
    expect(screen.getByText(/B2/)).toBeInTheDocument();
  });

  it("has ten French topic filters without emoji, the selected one pressed", async () => {
    const p = renderPage({ filters: { items: NEWS_TOPICS, active: "sports", onSelect: vi.fn() } });
    const group = screen.getByRole("group", { name: /topics/i });
    const buttons = within(group).getAllByRole("button");
    expect(buttons).toHaveLength(10);
    expect(buttons[0]).toHaveTextContent(/^Tous$/);
    expect(group.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(within(group).getByRole("button", { name: "Sport" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(within(group).getByRole("button", { name: "Monde" }));
    expect(p.filters.onSelect).toHaveBeenCalledWith("world");
  });

  it("makes the first article the lead and the next ones the side column", () => {
    renderPage({ articles: make(6) });
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(["Titre 1", "Titre 2", "Titre 3", "Titre 4", "Titre 5", "Titre 6"]);
    expect(screen.getByText("Résumé 1")).toBeInTheDocument();
    expect(screen.queryByText("Résumé 2")).not.toBeInTheDocument();
    expect(screen.getByText("Titre 2").closest("a")).toHaveAttribute("href", "/news/2");
  });

  it("renders one article without a side column", () => {
    const { container } = render(
      <MemoryRouter>
        <FrontPage date="2026-11-30" filters={{ items: NEWS_TOPICS, active: "", onSelect: vi.fn() }} articles={make(1)} onGenerate={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(1);
    expect(container.querySelector(".lg\\:border-l")).toBeNull();
  });

  it("puts the second of two articles in the side column", () => {
    const { container } = render(
      <MemoryRouter>
        <FrontPage date="2026-11-30" filters={{ items: NEWS_TOPICS, active: "", onSelect: vi.fn() }} articles={make(2)} onGenerate={vi.fn()} />
      </MemoryRouter>,
    );
    expect(container.querySelector(".lg\\:border-l")).toContainElement(screen.getByText("Titre 2"));
  });

  it("gives read articles the quieter title colour", () => {
    renderPage({ articles: [art(1), art(2, { seen: true })] });
    expect(screen.getByText("Titre 2").closest("a")).toHaveClass("text-fg-3");
    expect(screen.getByText("Titre 1").closest("a")).toHaveClass("text-fg");
  });

  it("calls onGenerate and shows a busy state", async () => {
    const p = renderPage({ generating: true });
    const btn = screen.getByRole("button", { name: /new article/i });
    expect(btn).toHaveAttribute("aria-busy", "true");
    expect(btn).toBeDisabled();
    expect(p.onGenerate).not.toHaveBeenCalled();
  });

  it("calls onGenerate on click", async () => {
    const p = renderPage();
    await userEvent.click(screen.getByRole("button", { name: /new article/i }));
    expect(p.onGenerate).toHaveBeenCalledTimes(1);
  });

  it("says so in one sentence when there are no articles", () => {
    renderPage({ articles: [] });
    expect(screen.getByText(/No articles for this topic/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /new article/i })).toBeInTheDocument();
  });
});
