import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import i18n from "../../../../i18n";

const startReview = vi.fn();
vi.mock("../../../../api/core", () => ({
  startReview: (...args) => startReview(...args),
}));

import { ReadinessWidget } from "../ReadinessWidget";
import { QuickAskWidget } from "../QuickAskWidget";
import { WidgetBoard } from "../WidgetBoard";
import { resolveWidgets } from "../widgetConfig";

const HOME_SAMPLE = {
  date: "2026-12-22",
  daily_goal: { goal_minutes: 15, estimated_minutes: 8, activities_today: 5, goal_reached: false },
  rhythm: {
    streak: 5,
    longest_streak: 12,
    srs_due: 4,
    core_review: { due: 3, next_due_at: null, has_practised: true, open_review_id: null },
    week_xp: 90,
    week_days: [{ date: "2026-12-22", active: true, xp: 15 }],
  },
  daily_pick: {
    kind: "word",
    headword: "emprunter",
    meaning: "to borrow",
    reason: "new_word",
    saved_to_srs: false,
  },
  readiness: {
    kind: "tcf",
    target: { nclc: 7, band: "B2", upper_of_band: false, next_band: "C1" },
    exam_date: "2027-02-07",
    weeks_left: { weeks: 7, passed: false },
    // The real build_report shape (apps/core/report/bands.py overall()).
    overall: { status: "behind", sections: ["writing"] },
    sections: [
      { skill: "listening", exam: { band: "B2", below: false, confirmed: true, tests: 2, full: 0 }, daily: { band: "B2", answers: 10, practised: true }, status: "at_target" },
      { skill: "reading", exam: { band: "B2", below: false, confirmed: true, tests: 2, full: 0 }, daily: { band: "B2", answers: 10, practised: true }, status: "at_target" },
      { skill: "writing", exam: { band: "B1", below: false, confirmed: true, tests: 1, full: 0 }, daily: { band: "B1", answers: 2, practised: true }, status: "below_target" },
      { skill: "speaking", exam: { band: null, below: false, confirmed: false, tests: 0, full: 0 }, daily: { band: null, answers: 0, practised: false }, status: "not_enough" },
    ],
  },
  quick_ask: {
    suggestions: [
      { kind: "explain_point", label: "passer avec être" },
      { kind: "article_discussion", label: "Une bibliothèque ouverte" },
    ],
    agents: [
      { slug: "grammar-coach", name: "Grammar Coach", tagline: "Clear rules" },
      { slug: "writing-partner", name: "Writing Partner", tagline: "Short feedback" },
    ],
  },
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

describe("widgetConfig.resolveWidgets", () => {
  it("uses mode-aware defaults for general, exam and agentic", () => {
    expect(resolveWidgets({ mode: "general" }).visible).toEqual(["daily_goal", "word_of_day", "rhythm"]);
    expect(resolveWidgets({ mode: "exam" }).visible).toEqual(["readiness", "daily_goal", "word_of_day"]);
    expect(resolveWidgets({ mode: "agentic" }).visible).toEqual(["quick_ask", "daily_goal", "word_of_day"]);
  });

  it("sanitizes saved preferences and appends missing IDs", () => {
    const res = resolveWidgets({
      mode: "general",
      preferences: {
        today_widgets: {
          order: ["quick_ask", "unknown", "daily_goal"],
          hidden: ["rhythm", "bogus"],
        },
      },
    });
    expect(res.order).toEqual(["quick_ask", "daily_goal", "word_of_day", "rhythm", "readiness"]);
    expect(res.hidden).toEqual(["rhythm"]);
    expect(res.visible).toEqual(["quick_ask", "daily_goal", "word_of_day", "readiness"]);
  });
});

describe("ReadinessWidget", () => {
  it("renders TCF target, countdown, 4 section bands and report/exam links", () => {
    render(
      <MemoryRouter>
        <ReadinessWidget readiness={HOME_SAMPLE.readiness} />
      </MemoryRouter>,
    );
    expect(screen.getByText("Exam readiness")).toBeInTheDocument();
    expect(screen.getByText("NCLC 7 (B2)")).toBeInTheDocument();
    expect(screen.getByText("exam in 7 weeks")).toBeInTheDocument();
    expect(screen.getByText("Behind on writing.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Full report" })).toHaveAttribute("href", "/report");
    expect(screen.getByRole("link", { name: "Practice test" })).toHaveAttribute("href", "/exam-prep");
  });

  it.each([
    ["fr", "B2, à confirmer", "sous B1"],
    ["en", "B2, to confirm", "below B1"],
  ])("says in %s that a level is to confirm, and only then", async (lang, toConfirm, below) => {
    await i18n.changeLanguage(lang);
    const [listening, reading, writing, speaking] = HOME_SAMPLE.readiness.sections;
    const sections = [
      { ...listening, exam: { band: "B2", below: false, confirmed: false, tests: 1, full: 1 }, status: "not_enough" },
      reading,
      { ...writing, exam: { band: "B1", below: true, confirmed: false, tests: 6, full: 0 } },
      speaking,
    ];
    render(
      <MemoryRouter>
        <ReadinessWidget readiness={{ ...HOME_SAMPLE.readiness, sections }} />
      </MemoryRouter>,
    );
    const pills = screen.getAllByRole("listitem");
    expect(pills.map((li) => li.lastElementChild.textContent)).toEqual([toConfirm, "B2", below, "?"]);
    // The longer label goes under the name in a narrow tile, never out of it.
    for (const pill of pills) expect(pill).toHaveClass("flex-wrap");
  });

  it("shows the Exam prep hub's short section names, with the full name as accessible text", async () => {
    await i18n.changeLanguage("fr");
    render(
      <MemoryRouter>
        <ReadinessWidget readiness={HOME_SAMPLE.readiness} />
      </MemoryRouter>,
    );
    const pills = screen.getAllByRole("listitem");
    const read = (li) => ({
      shown: li.querySelector('[aria-hidden="true"]')?.textContent,
      spoken: li.querySelector(".sr-only")?.textContent,
      clipped: li.querySelector(".truncate") !== null,
    });
    expect(pills.map(read)).toEqual([
      { shown: "Écoute", spoken: "Compréhension orale", clipped: false },
      { shown: "Lecture", spoken: "Compréhension écrite", clipped: false },
      { shown: "Écriture", spoken: "Expression écrite", clipped: false },
      { shown: "Oral", spoken: "Expression orale", clipped: false },
    ]);
    expect(pills[0]).toHaveTextContent("Compréhension orale");
    expect(pills[0]).toHaveTextContent("B2");

    await i18n.changeLanguage("en");
    expect(screen.getAllByRole("listitem").map((li) => read(li).shown)).toEqual([
      "Listening",
      "Reading",
      "Writing",
      "Speaking",
    ]);
  });

  it("says the same overall line as /report: behind, on track and not enough", async () => {
    const tcf = (overall) => ({ ...HOME_SAMPLE.readiness, overall });
    const { rerender } = render(
      <MemoryRouter>
        <ReadinessWidget readiness={tcf({ status: "behind", sections: ["writing", "speaking"] })} />
      </MemoryRouter>,
    );
    expect(screen.getByText("Behind on writing and speaking.")).toHaveClass("text-warn");

    rerender(
      <MemoryRouter>
        <ReadinessWidget readiness={tcf({ status: "on_track", sections: [] })} />
      </MemoryRouter>,
    );
    expect(screen.getByText("On track.")).toHaveClass("text-ok");

    rerender(
      <MemoryRouter>
        <ReadinessWidget readiness={tcf({ status: "not_enough", sections: ["speaking"] })} />
      </MemoryRouter>,
    );
    expect(screen.getByText("Not enough exam practice yet in speaking.")).toBeInTheDocument();

    await i18n.changeLanguage("fr");
    rerender(
      <MemoryRouter>
        <ReadinessWidget readiness={tcf({ status: "behind", sections: ["writing"] })} />
      </MemoryRouter>,
    );
    expect(screen.getByText(i18n.t("report.overall.behind", { sections: i18n.t("report.sectionInLine.writing") }))).toBeInTheDocument();
  });

  it("renders weakest practised points for non-TCF learners with guide link", () => {
    render(
      <MemoryRouter>
        <ReadinessWidget
          readiness={{
            kind: "points",
            weakest: [
              { key: "g1", label_fr: "le subjonctif", label_en: "subjunctive", grammar_slug: "subjonctif" },
              { key: "w1", label_fr: "malgre", label_en: "despite", grammar_slug: null },
            ],
          }}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("Focus points")).toBeInTheDocument();
    expect(screen.getByText("le subjonctif")).toBeInTheDocument();
    // The grammar guide route is /grammar/topics/:slug (App.jsx).
    expect(screen.getByRole("link", { name: "Guide" })).toHaveAttribute("href", "/grammar/topics/subjonctif");
    expect(screen.getByRole("button", { name: "Practise" })).toBeInTheDocument();
  });

  it("keeps its status region mounted and announces a review that cannot start in words", async () => {
    startReview.mockRejectedValueOnce({ response: { status: 409 } });
    render(
      <MemoryRouter>
        <ReadinessWidget
          readiness={{
            kind: "points",
            weakest: [{ key: "w1", label_fr: "malgre", label_en: "despite", grammar_slug: null }],
          }}
        />
      </MemoryRouter>,
    );
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();
    expect(status).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Practise weakest" }));
    await waitFor(() => expect(status).toHaveTextContent("Nothing to review right now."));
    expect(screen.getByRole("status")).toBe(status);
  });

  it("renders nothing when there are no practised points", () => {
    const { container } = render(
      <MemoryRouter>
        <ReadinessWidget readiness={{ kind: "points", weakest: [] }} />
      </MemoryRouter>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe("QuickAskWidget", () => {
  it("passes typed learner text only in router state, never in the URL query string", () => {
    render(
      <MemoryRouter initialEntries={["/today"]}>
        <Routes>
          <Route path="/today" element={<QuickAskWidget quickAsk={HOME_SAMPLE.quick_ask} />} />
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
          <Route path="/today" element={<QuickAskWidget quickAsk={HOME_SAMPLE.quick_ask} />} />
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
        <QuickAskWidget quickAsk={HOME_SAMPLE.quick_ask} />
      </MemoryRouter>,
    );
    // Session labels and article titles stay out of URLs: the chips carry router state.
    expect(screen.getByRole("link", { name: "passer avec être" })).toHaveAttribute("href", "/assistant");
    expect(screen.getByRole("link", { name: "Discuss today's article" })).toHaveAttribute("href", "/assistant");
    expect(screen.getByRole("link", { name: "Grammar Coach" })).toHaveAttribute("href", "/agents/grammar-coach");
    expect(screen.getByRole("link", { name: "Writing Partner" })).toHaveAttribute("href", "/agents/writing-partner");
  });
});

describe("WidgetBoard mode-aware ordering", () => {
  it("leads with Readiness in exam mode and Quick Ask in agentic mode", () => {
    const { container, rerender } = render(
      <MemoryRouter>
        <WidgetBoard home={HOME_SAMPLE} user={{ mode: "exam" }} />
      </MemoryRouter>,
    );
    expect([...container.querySelectorAll("[data-widget]")].map((n) => n.dataset.widget)).toEqual([
      "readiness",
      "daily_goal",
      "word_of_day",
    ]);

    rerender(
      <MemoryRouter>
        <WidgetBoard home={HOME_SAMPLE} user={{ mode: "agentic" }} />
      </MemoryRouter>,
    );
    expect([...container.querySelectorAll("[data-widget]")].map((n) => n.dataset.widget)).toEqual([
      "quick_ask",
      "daily_goal",
      "word_of_day",
    ]);
  });

  it("leaves Readiness out when home has no readiness (nothing practised yet)", () => {
    const { container } = render(
      <MemoryRouter>
        <WidgetBoard home={{ ...HOME_SAMPLE, readiness: null }} user={{ mode: "exam" }} />
      </MemoryRouter>,
    );
    expect([...container.querySelectorAll("[data-widget]")].map((n) => n.dataset.widget)).toEqual([
      "daily_goal",
      "word_of_day",
    ]);
  });

  it("hides cleanly when every widget is hidden", () => {
    const { container } = render(
      <MemoryRouter>
        <WidgetBoard
          home={HOME_SAMPLE}
          user={{
            mode: "general",
            preferences: {
              today_widgets: {
                order: ["daily_goal", "word_of_day", "rhythm", "readiness", "quick_ask"],
                hidden: ["daily_goal", "word_of_day", "rhythm", "readiness", "quick_ask"],
              },
            },
          }}
        />
      </MemoryRouter>,
    );
    expect(container.querySelector("[data-widget]")).toBeNull();
  });
});
