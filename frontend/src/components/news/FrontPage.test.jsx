import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import "../../i18n";
import { FrontPage } from "./FrontPage";

const art = (id, extra = {}) => ({ id, title: `Titre ${id}`, summary: `Résumé ${id}`, topic: "culture", read_minutes: 4, seen: false, ...extra });
const make = (n) => Array.from({ length: n }, (_, i) => art(i + 1));

function renderPage(props = {}) {
  const p = {
    date: "2026-11-30",
    articles: make(3),
    onGenerate: vi.fn(),
    generating: false,
    ...props,
  };
  render(<MemoryRouter><FrontPage {...p} /></MemoryRouter>);
  return p;
}

describe("FrontPage", () => {
  it("shows the masthead and the French date (the level is the header's line, not the paper's)", () => {
    renderPage();
    const masthead = screen.getByText("Le Journal de Lingaru");
    expect(masthead.tagName).toBe("P");
    expect(masthead).toHaveAttribute("lang", "fr");
    expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
    const date = screen.getByText("lundi 30 novembre 2026");
    expect(date).toHaveAttribute("lang", "fr");
    expect(date.parentElement).toHaveTextContent(/^lundi 30 novembre 2026$/);
  });

  it("is a newsprint page with the glass edge, and has no topic filters of its own", () => {
    renderPage();
    const page = document.querySelector("[data-front-page]");
    expect(page).toHaveClass("rounded-panel", "border-(--glass-edge)", "bg-[var(--newsprint)]");
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("makes the first article the lead and the next ones the side column", () => {
    renderPage({ articles: make(6) });
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(["Titre 1", "Titre 2", "Titre 3", "Titre 4", "Titre 5", "Titre 6"]);
    expect(screen.getByText("Résumé 1")).toBeInTheDocument();
    expect(screen.queryByText("Résumé 2")).not.toBeInTheDocument();
    expect(screen.getByText("Titre 2").closest("a")).toHaveAttribute("href", "/news/2");
  });

  it("keeps the French signs with their word; the summary is in the other language", () => {
    const articles = [art(1, { title: "Qui gagne ?", summary: "Result : a draw" }), art(2, { title: "Lyon : la fête" })];
    renderPage({ articles, lang: "fr" });
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Qui gagne\u00a0?", "Lyon\u00a0: la fête"]);
    expect(screen.getByText("Result : a draw").textContent).toBe("Result : a draw");
  });

  it("an English title is shown as written, its French summary with its signs kept", () => {
    renderPage({ articles: [art(1, { title: "Result : a draw", summary: "Qui gagne ?" })], lang: "en" });
    expect(screen.getByText("Result : a draw").textContent).toBe("Result : a draw");
    expect(screen.getByText("Qui gagne ?").textContent).toBe("Qui gagne\u00a0?");
  });

  it("renders one article without a side column", () => {
    const { container } = render(
      <MemoryRouter>
        <FrontPage date="2026-11-30" articles={make(1)} onGenerate={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole("heading", { level: 2 })).toHaveLength(1);
    expect(container.querySelector(".lg\\:border-l")).toBeNull();
  });

  it("puts the second of two articles in the side column", () => {
    const { container } = render(
      <MemoryRouter>
        <FrontPage date="2026-11-30" articles={make(2)} onGenerate={vi.fn()} />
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

  it("tells a magazine article from news with a short word after its topic", () => {
    renderPage({ articles: [art(1), art(2, { is_magazine: true }), art(3, { is_magazine: true, topic: "" })] });
    const line = (title) => screen.getByRole("heading", { name: title }).closest("article").lastElementChild;
    expect(line("Titre 1")).toHaveTextContent(/^Culture · 4 min$/);
    expect(line("Titre 2")).toHaveTextContent(/^Culture · Background$/);
    expect(line("Titre 3")).toHaveTextContent(/^Background$/);
  });
});
