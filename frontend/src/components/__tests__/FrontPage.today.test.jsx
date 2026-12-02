import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import "../../i18n";
import { FrontPage } from "../news/FrontPage";

const ARTICLES = [
  { id: 1, title: "Première", topic: "politics", seen: false, in_today_session: false },
  { id: 2, title: "Seconde", topic: "sports", seen: false, in_today_session: true },
  { id: 3, title: "Troisième", topic: "tech", seen: false },
];

describe("News today note", () => {
  it("shows the today note only on the flagged story", () => {
    render(
      <MemoryRouter>
        <FrontPage
          date={new Date(2026, 10, 30)}
          filters={{ items: [], active: "", onSelect: () => {} }}
          articles={ARTICLES}
        />
      </MemoryRouter>,
    );
    const notes = screen.getAllByText("dans ta séance du jour");
    expect(notes).toHaveLength(1);
    const link = notes[0].closest("a");
    expect(link).toHaveAttribute("href", "/today");
    expect(notes[0].closest("[lang='fr']")).not.toBeNull();
    expect(notes[0].closest("article")).toHaveTextContent("Seconde");
  });
});
