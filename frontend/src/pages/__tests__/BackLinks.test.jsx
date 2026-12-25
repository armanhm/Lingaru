import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";

// The pages that used to say "Back to Dashboard": practice pages now lead back
// to Practice, the missing page to Today, in English and in French.
const authValue = { user: { username: "camille", target_language: "en", preferences: {} } };
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authValue }));
vi.mock("../../api/client", () => ({
  default: { get: vi.fn(() => Promise.reject(new Error("none"))), post: vi.fn() },
}));
vi.mock("../../api/progress", () => ({
  getFlashcards: vi.fn(() => Promise.resolve({
    data: { cards: [], plan: { reviews: 0, new: 0, done: 0, waiting: 0, finished: true, next_day: null, more: false } },
  })),
  submitSRSReview: vi.fn(),
  undoSRSReview: vi.fn(),
  getConjugationVerbs: vi.fn(() => new Promise(() => {})),
  checkConjugation: vi.fn(),
}));
vi.mock("../../api/media", () => ({
  startDictation: vi.fn(),
  checkDictation: vi.fn(),
  checkPronunciation: vi.fn(),
  generateTTS: vi.fn(),
}));

import NotFound from "../NotFound";
import RandomQuiz from "../RandomQuiz";
import SRSReview from "../SRSReview";
import Dictation from "../Dictation";
import Pronunciation from "../Pronunciation";
import ConjugationDrill from "../ConjugationDrill";

const show = (el) => render(<MemoryRouter>{el}</MemoryRouter>);

describe("back links", () => {
  beforeEach(async () => {
    await i18n.changeLanguage("en");
  });

  it("the missing page leads back to Today", async () => {
    const { unmount } = show(<NotFound />);
    expect(screen.getByRole("link", { name: "Back to Today" })).toHaveAttribute("href", "/today");
    unmount();
    await i18n.changeLanguage("fr");
    show(<NotFound />);
    expect(screen.getByRole("link", { name: "Retour à Aujourd'hui" })).toHaveAttribute("href", "/today");
  });

  it.each([
    ["RandomQuiz", <RandomQuiz key="q" />],
    ["SRSReview", <SRSReview key="s" />],
    ["Dictation", <Dictation key="d" />],
    ["Pronunciation", <Pronunciation key="p" />],
    ["ConjugationDrill", <ConjugationDrill key="c" />],
  ])("%s leads back to Practice", async (_, page) => {
    const { unmount } = show(page);
    const link = await screen.findByRole("link", { name: /Back to Practice/ });
    expect(link).toHaveAttribute("href", "/practice");
    expect(document.body.textContent).not.toMatch(/dashboard/i);
    unmount();
    await i18n.changeLanguage("fr");
    show(page);
    expect(await screen.findByRole("link", { name: /Retour à l'entraînement/ })).toHaveAttribute("href", "/practice");
  });
});
