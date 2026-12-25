import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import i18n from "../../../../i18n";

const startReview = vi.fn();
vi.mock("../../../../api/core", () => ({
  startReview: (...args) => startReview(...args),
}));

import { QuickAskWidget } from "../QuickAskWidget";

const QUICK_ASK = {
  suggestions: [
    { kind: "explain_point", label: "passer avec être" },
    { kind: "article_discussion", label: "Une bibliothèque ouverte" },
  ],
  agents: [
    { slug: "grammar-coach", name: "Grammar Coach", tagline: "Clear rules" },
    { slug: "writing-partner", name: "Writing Partner", tagline: "Short feedback" },
  ],
};

function AssistantProbe() {
  const location = useLocation();
  return (
    <div data-testid="assistant-probe">
      <span data-testid="probe-search">{location.search}</span>
      <span data-testid="probe-state">{location.state?.prompt || ""}</span>
    </div>
  );
}

beforeEach(async () => {
  startReview.mockReset();
  await i18n.changeLanguage("en");
});

describe("QuickAskWidget", () => {
  it("passes typed learner text only in router state, never in the URL query string", () => {
    render(
      <MemoryRouter initialEntries={["/today"]}>
        <Routes>
          <Route path="/today" element={<QuickAskWidget quickAsk={QUICK_ASK} />} />
          <Route path="/assistant" element={<AssistantProbe />} />
        </Routes>
      </MemoryRouter>,
    );

    const input = screen.getByLabelText("Ask your French tutor");
    fireEvent.change(input, { target: { value: "My private question about venir" } });
    fireEvent.submit(input.closest("form"));

    expect(screen.getByTestId("probe-state")).toHaveTextContent("My private question about venir");
    expect(screen.getByTestId("probe-search")).toHaveTextContent("");
  });

  it("hands a chip's prompt over in router state, never in the URL", () => {
    render(
      <MemoryRouter initialEntries={["/today"]}>
        <Routes>
          <Route path="/today" element={<QuickAskWidget quickAsk={QUICK_ASK} />} />
          <Route path="/assistant" element={<AssistantProbe />} />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("link", { name: "Discuss today's article" }));
    expect(screen.getByTestId("probe-search")).toBeEmptyDOMElement();
    expect(screen.getByTestId("probe-state")).toHaveTextContent(
      "Let's discuss today's article \"Une bibliothèque ouverte\" in French.",
    );
  });

  it("renders fixed suggestion chips and active agent links without emojis", () => {
    render(
      <MemoryRouter>
        <QuickAskWidget quickAsk={QUICK_ASK} />
      </MemoryRouter>,
    );
    // Session labels and article titles stay out of URLs: the chips carry router state.
    expect(screen.getByRole("link", { name: "passer avec être" })).toHaveAttribute("href", "/assistant");
    expect(screen.getByRole("link", { name: "Discuss today's article" })).toHaveAttribute("href", "/assistant");
    expect(screen.getByRole("link", { name: "Grammar Coach" })).toHaveAttribute("href", "/agents/grammar-coach");
    expect(screen.getByRole("link", { name: "Writing Partner" })).toHaveAttribute("href", "/agents/writing-partner");
  });
});
