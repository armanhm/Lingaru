import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import en from "../../../locales/en.json";

const authValue = { user: null, logout: vi.fn() };
vi.mock("../../../contexts/AuthContext", () => ({ useAuth: () => authValue }));

vi.mock("../../../api/core", () => ({ getReviewSummary: vi.fn(), startReview: vi.fn() }));
import { getReviewSummary, startReview } from "../../../api/core";
import PracticeHub from "../PracticeHub";
import ReadHub from "../ReadHub";
import AskHub from "../AskHub";
import YouHub from "../YouHub";

const Review = () => <p>{`review ${useLocation().search}`}</p>;

function renderHub(Hub) {
  return render(
    <MemoryRouter initialEntries={["/hub"]}>
      <Routes>
        <Route path="/hub" element={<Hub />} />
        <Route path="/login" element={<p>login page</p>} />
        <Route path="/today/review" element={<Review />} />
      </Routes>
    </MemoryRouter>,
  );
}

const tileNames = () =>
  within(screen.getByRole("list"))
    .getAllByRole("listitem")
    .map((li) => li.querySelector("[data-tile-label]").textContent);

describe("hub pages", () => {
  beforeEach(() => {
    authValue.user = { username: "camille", mode: "general", target_language: "fr", tcf_target_nclc: 7 };
    authValue.logout.mockReset();
    getReviewSummary.mockReset().mockReturnValue(new Promise(() => {}));
    startReview.mockReset().mockResolvedValue({ data: { id: 31 } });
  });

  const summary = (over) => getReviewSummary.mockResolvedValue({ data: { due: 0, next_due_at: null, has_practised: true, open_review_id: null, ...over } });
  it("Practice always has a way into the review of the practice points, with the count when it is known", async () => {
    const user = userEvent.setup();
    summary({ due: 4 });
    let view = renderHub(PracticeHub);
    expect(await screen.findByRole("button", { name: /Review your practice points.*4 points due for review/ })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Review your practice points/ }));
    expect(startReview).toHaveBeenCalledWith("due");
    expect(await screen.findByText("review ?id=31")).toBeInTheDocument();
    view.unmount();

    summary({});
    view = renderHub(PracticeHub);
    await user.click(await screen.findByRole("button", { name: /Practise your weakest points/ }));
    expect(startReview).toHaveBeenLastCalledWith("weakest");
    view.unmount();

    startReview.mockClear();
    summary({ due: 4, open_review_id: 12 });
    view = renderHub(PracticeHub);
    await user.click(await screen.findByRole("button", { name: /Continue your review/ }));
    expect(screen.getByText("review ?id=12")).toBeInTheDocument();
    expect(startReview).not.toHaveBeenCalled();
    view.unmount();
  });

  it("a new learner is not offered what they miss most", async () => {
    summary({ has_practised: false });
    renderHub(PracticeHub);
    const tile = await screen.findByRole("button", { name: /Review your practice points.*What you practise comes back here/ });
    expect(screen.queryByText(/weakest|miss most|missed/)).not.toBeInTheDocument();
    await userEvent.click(tile);
    expect(startReview).toHaveBeenCalledWith("due");
  });

  it("the review tile stays when the count cannot be read, and says when there is nothing to review", async () => {
    getReviewSummary.mockRejectedValue(new Error("down"));
    startReview.mockRejectedValue({ response: { status: 409 } });
    const view = renderHub(PracticeHub);
    await userEvent.click(screen.getByRole("button", { name: /Review your practice points/ }));
    await vi.waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(en.review.nothingNow));
    view.unmount();
    authValue.user = { username: "sam", mode: "general", target_language: "en" };
    getReviewSummary.mockClear();
    renderHub(PracticeHub);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(getReviewSummary).not.toHaveBeenCalled();
  });

  it("each hub is titled with its place and lists glass tiles with a drawn icon and one line", () => {
    for (const [Hub, place] of [[PracticeHub, "practice"], [ReadHub, "read"], [AskHub, "ask"], [YouHub, "you"]]) {
      const { unmount } = renderHub(Hub);
      expect(screen.getByRole("heading", { level: 1, name: en.shell.places[place] })).toBeInTheDocument();
      const items = within(screen.getByRole("list")).getAllByRole("listitem");
      expect(items.length).toBeGreaterThan(1);
      for (const li of items) {
        const tile = li.firstChild;
        expect(tile).toHaveClass("glass");
        expect(tile.querySelector("svg")).not.toBeNull();
        expect(tile.querySelector("[data-tile-line]").textContent.length).toBeGreaterThan(0);
      }
      unmount();
    }
  });

  it("every tile of a hub grid shares one height: equal rows, each tile filling its cell, content at the top", () => {
    for (const Hub of [PracticeHub, ReadHub, AskHub, YouHub]) {
      const { unmount } = renderHub(Hub);
      const grid = screen.getByRole("list");
      // Side by side, every row is as tall as the tallest tile (across rows
      // too); a phone's single column keeps each tile's own height.
      expect(grid).toHaveClass("grid", "sm:grid-cols-2", "sm:auto-rows-fr");
      expect(grid.className).not.toMatch(/(^|\s)auto-rows-fr/);
      expect(grid.className).not.toMatch(/items-(start|center|end)/);
      for (const li of within(grid).getAllByRole("listitem")) {
        const tile = li.firstChild;
        expect(tile).toHaveClass("h-full", "items-start");
        expect(tile).not.toHaveClass("items-center");
        // The height grows to fit; nothing clips the text.
        expect(tile.className).not.toMatch(/(^|\s)(h-\d|max-h-|overflow-hidden|line-clamp|truncate)/);
      }
      unmount();
    }
  });

  it("hubs filter by language and tcf", () => {
    // A learner of French with a TCF target: the report. Our notes are for everyone.
    let view = renderHub(YouHub);
    expect(screen.getByRole("link", { name: new RegExp(en.nav.report) })).toHaveAttribute("href", "/report");
    view.unmount();
    view = renderHub(ReadHub);
    expect(screen.getByRole("link", { name: new RegExp(en.nav.ourNotes) })).toHaveAttribute("href", "/our-notes");
    view.unmount();

    // A learner of English: no report.
    authValue.user = { username: "sam", mode: "general", target_language: "en", tcf_target_nclc: 7 };
    view = renderHub(YouHub);
    expect(screen.queryByRole("link", { name: new RegExp(en.nav.report) })).not.toBeInTheDocument();
    view.unmount();
    view = renderHub(ReadHub);
    expect(screen.getByRole("link", { name: new RegExp(en.nav.ourNotes) })).toHaveAttribute("href", "/our-notes");
    view.unmount();

    // French without a target: no report.
    authValue.user = { username: "camille", mode: "general", target_language: "fr", tcf_target_nclc: null };
    renderHub(YouHub);
    expect(screen.queryByRole("link", { name: new RegExp(en.nav.report) })).not.toBeInTheDocument();
  });

  it("exam mode leads Practice with exam practice", () => {
    authValue.user.mode = "exam";
    let view = renderHub(PracticeHub);
    expect(tileNames()[0]).toBe(en.nav.examPrep);
    view.unmount();
    authValue.user.mode = "general";
    view = renderHub(PracticeHub);
    expect(tileNames()[0]).toBe(en.nav.dictation);
    expect(tileNames().at(-1)).toBe(en.nav.examPrep);
  });

  it("You holds settings and logs out", async () => {
    const user = userEvent.setup();
    renderHub(YouHub);
    expect(screen.getByRole("link", { name: new RegExp(en.nav.settings) })).toHaveAttribute("href", "/settings");
    await user.click(screen.getByRole("button", { name: new RegExp(en.nav.logout) }));
    expect(authValue.logout).toHaveBeenCalledTimes(1);
    expect(screen.getByText("login page")).toBeInTheDocument();
  });

  it("shows no emoji", () => {
    for (const Hub of [PracticeHub, ReadHub, AskHub, YouHub]) {
      const { container, unmount } = renderHub(Hub);
      expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
      expect(container.textContent).not.toContain(String.fromCodePoint(0x2014));
      unmount();
    }
  });
});
