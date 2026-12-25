import { describe, it, expect, vi, beforeEach } from "vitest";
import userEvent from "@testing-library/user-event";
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import i18n from "../../../../i18n";

vi.mock("../../../../api/core", () => ({ startReview: vi.fn() }));
vi.mock("../../../../api/progress", () => ({ saveWordToFlashcards: vi.fn() }));
vi.mock("../../../AudioPlayButton", () => ({ default: ({ text }) => <button type="button">Audio {text}</button> }));

import { DailyPickWidget } from "../DailyPickWidget";
import { startReview } from "../../../../api/core";
import { saveWordToFlashcards } from "../../../../api/progress";

function Where() {
  const location = useLocation();
  return <p data-send={location.state?.sendPrompt}>at {location.pathname + location.search}</p>;
}

function wrap(ui) {
  return render(
    <MemoryRouter initialEntries={["/today"]}>
      <Routes>
        <Route path="/today" element={ui} />
        <Route path="/today/review" element={<Where />} />
        <Route path="/progress" element={<Where />} />
        <Route path="/practice/srs" element={<Where />} />
        <Route path="/assistant" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

const WORD_PICK = {
  kind: "word",
  point_key: "word:emprunter",
  vocab_id: 142,
  headword: "emprunter",
  meaning: "to borrow",
  pronunciation: "ɑ̃.pʁœ̃.te",
  example: "J'emprunte deux livres.",
  source: "lesson",
  source_id: 12,
  reason: "new_word",
  saved_to_srs: false,
};

// The real ff-actuellement entry of data/traps_fr.json, as GET /api/core/home/ passes it through.
const TRAP_PICK = {
  kind: "trap",
  point_key: "trap:ff-actuellement",
  headword: "actuellement",
  meaning: "actuellement means currently",
  title: "actuellement means currently",
  explanation:
    "Actuellement means currently or at the moment: Actuellement, je travaille à Lyon. To say actually, in the sense of in fact, use en fait.",
  pairs: [
    { wrong: "actuellement", right: "en fait", lang: "fr" },
    { wrong: "actually", right: "currently", lang: "en" },
  ],
  reason: "new_trap",
};

// A live region must stay in the accessibility tree while empty, so a
// message is announced when it arrives: never display:none (Tailwind's
// hidden or empty:hidden).
function expectMountedLiveRegion(region) {
  expect(region).toBeInTheDocument();
  expect(region.className).not.toMatch(/(^|\s)(empty:)?hidden(\s|$)/);
  expect(region).not.toHaveAttribute("hidden");
}

beforeEach(async () => {
  startReview.mockReset();
  saveWordToFlashcards.mockReset();
  await i18n.changeLanguage("en");
});

describe("DailyPickWidget", () => {
  it("Ask the assistant asks for its question to be sent", async () => {
    const user = userEvent.setup();
    wrap(<DailyPickWidget pick={WORD_PICK} />);
    await user.click(screen.getByRole("link", { name: "Ask the assistant" }));
    expect(screen.getByText(/^at \/assistant\?prompt=/)).toHaveAttribute("data-send", "true");
  });

  it("renders frozen word pick with reason on its own line and 1-tap Save to flashcards", async () => {
    const user = userEvent.setup();
    saveWordToFlashcards.mockResolvedValue({ data: { id: 1, saved: true, created: true } });
    wrap(<DailyPickWidget pick={WORD_PICK} />);

    const card = screen.getByRole("region", { name: "Word of the day" });
    expect(within(card).getByText("emprunter")).toHaveAttribute("lang", "fr");
    expect(within(card).getByText("to borrow")).toBeInTheDocument();
    expect(within(card).getByText("New word at your level")).toBeInTheDocument();
    expect(within(card).getByRole("link", { name: "Ask the assistant" }).getAttribute("href")).toMatch(
      /^\/assistant\?prompt=/,
    );

    const saveBtn = within(card).getByRole("button", { name: "Save to flashcards" });
    await user.click(saveBtn);
    expect(saveWordToFlashcards).toHaveBeenCalledWith({
      word: "emprunter",
      meaning: "to borrow",
      example: "J'emprunte deux livres.",
      source: "lesson",
      sourceId: 12,
    });
    expect(await within(card).findByRole("button", { name: "Saved to flashcards" })).toBeDisabled();
  });

  it("sets the pronunciation in the normal text face, quiet, never monospace", () => {
    wrap(<DailyPickWidget pick={WORD_PICK} />);
    const ipa = screen.getByText("/ɑ̃.pʁœ̃.te/");
    expect(ipa.className).not.toMatch(/font-mono/);
    expect(ipa).toHaveClass("text-caption", "text-fg-2");
  });

  it("keeps the save status region mounted and empty before a save error fills it", async () => {
    const user = userEvent.setup();
    saveWordToFlashcards.mockRejectedValue(new Error("down"));
    wrap(<DailyPickWidget pick={WORD_PICK} />);
    const card = screen.getByRole("region", { name: "Word of the day" });
    const region = within(card).getByRole("status");
    expect(region).toBeEmptyDOMElement();
    expectMountedLiveRegion(region);

    await user.click(within(card).getByRole("button", { name: "Save to flashcards" }));
    expect(await within(card).findByText("Could not save right now.")).toBe(region);
    expectMountedLiveRegion(region);
  });

  it("renders nothing for a null pick (today's session not built yet)", () => {
    const { container } = wrap(<DailyPickWidget pick={null} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("renders the trap's real pairs, wrong and right, each in the pair's language", async () => {
    const user = userEvent.setup();
    wrap(<DailyPickWidget pick={TRAP_PICK} />);
    const card = screen.getByRole("region", { name: "Trap of the day" });
    await user.click(within(card).getByRole("button", { name: "Compare pair" }));

    const rows = within(card).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent(/Wrong:\s*actuellement\s*Right:\s*en fait/);
    expect(rows[1]).toHaveTextContent(/Wrong:\s*actually\s*Right:\s*currently/);
    for (const [row, pair] of rows.map((r, i) => [r, TRAP_PICK.pairs[i]])) {
      expect(within(row).getByText(pair.wrong)).toHaveAttribute("lang", pair.lang);
      expect(within(row).getByText(pair.right)).toHaveAttribute("lang", pair.lang);
    }
    // The English pair is never marked as French.
    expect(within(card).getByText("actually")).not.toHaveAttribute("lang", "fr");
  });

  it("renders trap pick, expands comparison tip, and restores focus to toggle on Escape", async () => {
    const user = userEvent.setup();
    wrap(<DailyPickWidget pick={TRAP_PICK} />);

    const card = screen.getByRole("region", { name: "Trap of the day" });
    expect(within(card).getByText("New trap to watch for")).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: "Save to flashcards" })).not.toBeInTheDocument();

    const toggle = within(card).getByRole("button", { name: "Compare pair" });
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(within(card).getByText(TRAP_PICK.explanation)).toBeInTheDocument();
    expect(within(card).getByText("en fait")).toHaveAttribute("lang", "fr");

    // Move focus inside the card then press Escape: tip closes and focus returns to toggle.
    within(card).getByRole("link", { name: "Ask the assistant" }).focus();
    await user.keyboard("{Escape}");
    expect(within(card).queryByText(TRAP_PICK.explanation)).not.toBeInTheDocument();
    expect(toggle).toHaveFocus();
  });
});
