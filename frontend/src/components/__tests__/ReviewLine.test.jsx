import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import userEvent from "@testing-library/user-event";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import i18n from "../../i18n";

vi.mock("../../api/core", () => ({
  getReviewSummary: vi.fn(),
  startReview: vi.fn(),
}));

import ReviewLine from "../core/ReviewLine";
import { getReviewSummary, startReview } from "../../api/core";

const summary = (over = {}) => ({
  data: { due: 8, next_due_at: null, has_practised: true, open_review_id: null, ...over },
});

function Where() {
  const location = useLocation();
  return <p>at {location.pathname + location.search}</p>;
}

function renderLine() {
  return render(
    <MemoryRouter initialEntries={["/today"]}>
      <Routes>
        <Route path="/today" element={<ReviewLine />} />
        <Route path="/today/review" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

// Tuesday 1 December 2026, 9:00 local time. Only Date is faked, so promises
// and the test library's timers run as usual.
const NOW = new Date(2026, 11, 1, 9, 0);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  getReviewSummary.mockReset();
  startReview.mockReset();
  await i18n.changeLanguage("en");
});

afterEach(() => {
  vi.useRealTimers();
});

describe("ReviewLine", () => {
  it("shows the due count and starts a due review", async () => {
    getReviewSummary.mockResolvedValue(summary());
    startReview.mockResolvedValue({ data: { id: 31 } });
    renderLine();
    const line = await screen.findByText("8 practice points due for review");
    expect(line.parentElement).toHaveClass("motion-rise");
    expect(line.parentElement.style.getPropertyValue("--motion-delay")).toBe("120ms");
    await userEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(startReview).toHaveBeenCalledWith("due");
    expect(await screen.findByText("at /today/review?id=31")).toBeInTheDocument();
  });

  it("sends one request when Start is pressed twice", async () => {
    getReviewSummary.mockResolvedValue(summary());
    let finish;
    startReview.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    renderLine();
    const start = await screen.findByRole("button", { name: "Start" });
    await userEvent.dblClick(start);
    await userEvent.click(start);
    expect(startReview).toHaveBeenCalledTimes(1);
    finish({ data: { id: 31 } });
    expect(await screen.findByText("at /today/review?id=31")).toBeInTheDocument();
  });

  it("says practice point for one", async () => {
    getReviewSummary.mockResolvedValue(summary({ due: 1 }));
    renderLine();
    expect(await screen.findByText("1 practice point due for review")).toBeInTheDocument();
  });

  it("continues an open review without starting a new one", async () => {
    getReviewSummary.mockResolvedValue(summary({ due: 5, open_review_id: 12 }));
    renderLine();
    await userEvent.click(await screen.findByRole("button", { name: "Continue review" }));
    expect(startReview).not.toHaveBeenCalled();
    expect(await screen.findByText("at /today/review?id=12")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start" })).not.toBeInTheDocument();
  });

  it("says when the next review is: tomorrow", async () => {
    getReviewSummary.mockResolvedValue(
      summary({ due: 0, next_due_at: new Date(2026, 11, 2, 7, 30).toISOString() }),
    );
    renderLine();
    expect(await screen.findByText("Nothing due. Next review tomorrow")).toBeInTheDocument();
  });

  it("says when the next review is: later today, a weekday, a date", async () => {
    getReviewSummary.mockResolvedValue(
      summary({ due: 0, next_due_at: new Date(2026, 11, 1, 18, 0).toISOString() }),
    );
    const { unmount } = renderLine();
    expect(await screen.findByText("Nothing due. Next review later today")).toBeInTheDocument();
    unmount();

    getReviewSummary.mockResolvedValue(
      summary({ due: 0, next_due_at: new Date(2026, 11, 4, 8, 0).toISOString() }),
    );
    const second = renderLine();
    expect(await screen.findByText("Nothing due. Next review on Friday")).toBeInTheDocument();
    second.unmount();

    getReviewSummary.mockResolvedValue(
      summary({ due: 0, next_due_at: new Date(2026, 11, 20, 8, 0).toISOString() }),
    );
    renderLine();
    const date = new Intl.DateTimeFormat("en", { day: "numeric", month: "long" }).format(new Date(2026, 11, 20));
    expect(await screen.findByText(`Nothing due. Next review on ${date}`)).toBeInTheDocument();
  });

  it("says the weekday in French for a French interface", async () => {
    await i18n.changeLanguage("fr");
    getReviewSummary.mockResolvedValue(
      summary({ due: 0, next_due_at: new Date(2026, 11, 3, 8, 0).toISOString() }),
    );
    renderLine();
    expect(await screen.findByText("Rien à revoir. Prochaine révision jeudi")).toBeInTheDocument();
  });

  it("offers the weakest points anyway when nothing is due", async () => {
    getReviewSummary.mockResolvedValue(
      summary({ due: 0, next_due_at: new Date(2026, 11, 2, 7, 30).toISOString() }),
    );
    startReview.mockResolvedValue({ data: { id: 40 } });
    renderLine();
    await userEvent.click(await screen.findByRole("button", { name: "Practise your weakest points anyway" }));
    expect(startReview).toHaveBeenCalledWith("weakest");
    expect(await screen.findByText("at /today/review?id=40")).toBeInTheDocument();
  });

  it("shows nothing when the learner has nothing practised", async () => {
    getReviewSummary.mockResolvedValue(summary({ due: 0, has_practised: false }));
    const { container } = renderLine();
    await vi.waitFor(() => expect(getReviewSummary).toHaveBeenCalled());
    await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
  });

  it("shows nothing when the summary cannot be loaded", async () => {
    getReviewSummary.mockRejectedValue(new Error("offline"));
    const { container } = renderLine();
    await vi.waitFor(() => expect(getReviewSummary).toHaveBeenCalled());
    await Promise.resolve();
    expect(container).toBeEmptyDOMElement();
  });

  it("says so in the line when there is nothing to review after all", async () => {
    getReviewSummary.mockResolvedValue(summary());
    startReview.mockRejectedValue({ response: { status: 409, data: { detail: "Nothing to review." } } });
    renderLine();
    await userEvent.click(await screen.findByRole("button", { name: "Start" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Nothing to review right now.");
    expect(screen.queryByText(/^at /)).not.toBeInTheDocument();
  });

  it("says so when the review cannot be started", async () => {
    getReviewSummary.mockResolvedValue(summary());
    startReview.mockRejectedValue(new Error("offline"));
    renderLine();
    await userEvent.click(await screen.findByRole("button", { name: "Start" }));
    expect(await screen.findByRole("status")).toHaveTextContent("We could not start the review. Try again.");
  });

  it("has no emoji and no em-dash", async () => {
    getReviewSummary.mockResolvedValue(summary({ due: 0, next_due_at: new Date(2026, 11, 2).toISOString() }));
    renderLine();
    await screen.findByText(/Nothing due/);
    expect(document.body.textContent).not.toMatch(/\p{Extended_Pictographic}|\u2014/u);
  });
});
