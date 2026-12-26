import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import { shellRoute } from "../../test/routeTable";

const h = vi.hoisted(() => ({
  getFeed: vi.fn(),
  generateMore: vi.fn(),
  interactWithCard: vi.fn(),
  user: { target_language: "fr" },
}));
vi.mock("../../api/discover", () => ({
  getFeed: h.getFeed,
  generateMore: h.generateMore,
  interactWithCard: h.interactWithCard,
}));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("../../components/AudioPlayButton", () => ({
  default: ({ text }) => <button type="button" data-audio={text}>play</button>,
}));

import Discover from "../Discover";

const PICTOGRAPH = /\p{Extended_Pictographic}/u;

const WORD = {
  id: 1,
  type: "word",
  language: "fr",
  title: "la voiture",
  summary: "la voiture, the car",
  interacted: false,
  content_json: {
    french: "la voiture",
    english: "the car",
    pronunciation: "la vwa.tyʁ",
    example: "La voiture roule vite.",
    part_of_speech: "nom",
    synonyms: ["l'auto", "le véhicule"],
    usage_note: "Familiar speech says la caisse.",
  },
};
const GRAMMAR = {
  id: 2,
  type: "grammar",
  language: "fr",
  title: "Le subjonctif",
  summary: "Après il faut que.",
  interacted: true,
  content_json: {
    explanation: "On l'emploie après **il faut que**.",
    formula: "il faut que + subjonctif",
    examples: ["Il faut que tu viennes.", "Il faut que je parte."],
  },
};
const TRIVIA = {
  id: 3,
  type: "trivia",
  language: "fr",
  title: "Le saviez-vous ?",
  summary: "The Eiffel Tower grows in summer.",
  interacted: false,
  content_json: {
    fact_fr: "La tour Eiffel grandit l'été.",
    fact_en: "The Eiffel Tower grows in summer.",
  },
};

function feed(cards) {
  h.getFeed.mockResolvedValue({ data: { results: structuredClone(cards) } });
}

async function renderPage() {
  render(<Discover />);
  await screen.findByRole("list", { name: "Postcards" }).catch(() => {});
}

beforeEach(() => {
  vi.clearAllMocks();
  h.user = { target_language: "fr" };
  feed([WORD, GRAMMAR, TRIVIA]);
  h.generateMore.mockResolvedValue({});
  h.interactWithCard.mockResolvedValue({});
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

const card = (name) => screen.getByRole("heading", { name }).closest("article");

describe("Discover", () => {
  it("sits on the sky as a Library page", async () => {
    expect(shellRoute("discover")).toEqual({ element: "<Surface sky><Discover /></Surface>", inGroup: false });
    const { container } = render(<Discover />);
    await screen.findByRole("list", { name: "Postcards" });
    expect(container.firstChild).toHaveClass("max-w-6xl");
  });

  it("has the Library header with Generate more under it", async () => {
    await renderPage();
    const title = screen.getByRole("heading", { level: 1, name: "Discover" });
    const header = title.closest("header");
    expect(within(header).getByText("Read")).toBeInTheDocument();
    expect(within(header).getByText("Bite-sized content, refreshed daily.")).toBeInTheDocument();
    const button = screen.getByRole("button", { name: "Generate more" });
    expect(header).not.toContainElement(button);
    expect(header.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(button.compareDocumentPosition(screen.getByRole("list", { name: "Postcards" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("states its loading, a failed generate (no Retry) and a failed load (Retry) as page states", async () => {
    let fail;
    h.getFeed.mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    render(<Discover />);
    expect(screen.getByRole("status")).toHaveAttribute("data-page-state", "loading");
    fail(new Error("down"));
    const loadError = await screen.findByRole("alert");
    expect(loadError.closest("[data-page-state]")).toHaveAttribute("data-page-state", "error");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    await screen.findByRole("list", { name: "Postcards" });
    h.generateMore.mockRejectedValue(new Error("nope"));
    await userEvent.click(screen.getByRole("button", { name: "Generate more" }));
    const genError = await screen.findByRole("alert");
    const state = genError.closest("[data-page-state]");
    expect(state).toHaveAttribute("data-page-state", "error");
    expect(within(state).queryByRole("button", { name: "Retry" })).toBeNull();
  });

  it("lays the postcards out two across from md and one on phones", async () => {
    await renderPage();
    const list = screen.getByRole("list", { name: "Postcards" });
    expect(list).toHaveClass("grid-cols-1", "md:grid-cols-2");
    expect(within(list).getAllByRole("article")).toHaveLength(3);
  });

  it("gives each postcard its French stamp word and an accessible name in the interface language", async () => {
    await renderPage();
    expect(within(card("la voiture")).getByRole("img", { name: "Word" })).toHaveTextContent("Mot");
    expect(within(card("Le subjonctif")).getByRole("img", { name: "Grammar" })).toHaveTextContent("Grammaire");
    expect(within(card("Le saviez-vous ?")).getByRole("img", { name: "Culture" })).toHaveTextContent("Culture");
  });

  it("names the stamp in French when the interface is French, the word stays the same", async () => {
    await i18n.changeLanguage("fr");
    await renderPage();
    expect(within(card("la voiture")).getByRole("img", { name: "Mot" })).toHaveTextContent("Mot");
  });

  it("gives an unknown type no stamp", async () => {
    feed([{ id: 9, type: "mystery", language: "fr", title: "Autre", summary: "x", interacted: true, content_json: {} }]);
    await renderPage();
    expect(within(card("Autre")).queryByRole("img")).not.toBeInTheDocument();
  });

  it("shows a word on the front with its translation and turns over to pronunciation, example, synonyms and usage note", async () => {
    await renderPage();
    const w = card("la voiture");
    expect(within(w).getByText("the car")).toBeInTheDocument();
    expect(within(w).queryByText("La voiture roule vite.")).not.toBeInTheDocument();
    const button = within(w).getByRole("button", { name: "More details" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(button).toHaveTextContent("Back to the front");
    expect(button).toHaveFocus();
    expect(within(w).getByText("La voiture roule vite.")).toHaveAttribute("lang", "fr");
    expect(within(w).getByText("/la vwa.tyʁ/")).toBeInTheDocument();
    expect(within(w).getByText("l'auto, le véhicule")).toBeInTheDocument();
    expect(within(w).getByText("Familiar speech says la caisse.")).toBeInTheDocument();
    expect(within(w).getByText("the car")).toBeInTheDocument();
    await userEvent.click(button);
    expect(within(w).getByText("the car")).toBeInTheDocument();
    expect(within(w).queryByText("La voiture roule vite.")).not.toBeInTheDocument();
  });

  it("turns a grammar card over to the explanation, the formula and the examples", async () => {
    await renderPage();
    const g = card("Le subjonctif");
    await userEvent.click(within(g).getByRole("button", { name: "More details" }));
    expect(await within(g).findByText("il faut que", { selector: "strong" })).toBeInTheDocument();
    expect(within(g).getByText("il faut que + subjonctif")).toBeInTheDocument();
    expect(within(g).getByText("Il faut que tu viennes.")).toHaveAttribute("lang", "fr");
    expect(within(g).getByText("Il faut que je parte.")).toBeInTheDocument();
  });

  it("lists grammar exceptions, and shows no Exceptions label for an empty list", async () => {
    feed([
      { ...GRAMMAR, content_json: { ...GRAMMAR.content_json, exceptions: ["Pas avec espérer.", "Rare avec penser."] } },
      { ...GRAMMAR, id: 5, title: "Le futur", content_json: { ...GRAMMAR.content_json, exceptions: [] } },
    ]);
    await renderPage();
    const g = card("Le subjonctif");
    await userEvent.click(within(g).getByRole("button", { name: "More details" }));
    expect(within(g).getByText("Pas avec espérer.").tagName).toBe("LI");
    expect(within(g).getByText("Rare avec penser.").tagName).toBe("LI");
    const empty = card("Le futur");
    await userEvent.click(within(empty).getByRole("button", { name: "More details" }));
    expect(within(empty).queryByText("Exceptions")).not.toBeInTheDocument();
  });

  it("sets a markdown grammar summary as plain text on the front", async () => {
    feed([{ ...GRAMMAR, summary: "**Etre** is key. | Pronoun | Conjugation | |---|---| | je | suis |" }]);
    await renderPage();
    expect(within(card("Le subjonctif")).getByText("Etre is key.")).toBeInTheDocument();
  });

  it("turns a trivia card over to the fact in French with the English behind the translation toggle", async () => {
    await renderPage();
    const t = card("Le saviez-vous ?");
    await userEvent.click(within(t).getByRole("button", { name: "More details" }));
    expect(within(t).getByText("La tour Eiffel grandit l'été.")).toHaveAttribute("lang", "fr");
    expect(within(t).getByText("La tour Eiffel grandit l'été.").closest("div")).toHaveClass("text-fg");
    expect(t.innerHTML).not.toMatch(/accent-strong\b[^"]*">La tour/);
    const toggle = within(t).getByText("Show the translation").closest("details");
    expect(toggle).not.toHaveAttribute("open");
    expect(within(toggle).getByText("The Eiffel Tower grows in summer.")).toHaveAttribute("lang", "en");
  });

  it("swaps the languages for a learner of English", async () => {
    h.user = { target_language: "en" };
    feed([
      { ...WORD, language: "en", title: "the car", content_json: { ...WORD.content_json, example: "The car is fast." } },
      TRIVIA,
    ].map((c) => (c.id === 3 ? { ...c, language: "en" } : c)));
    await renderPage();
    const w = card("the car");
    expect(within(w).getByText("the car")).toHaveAttribute("lang", "en");
    expect(within(w).getByText("la voiture")).toHaveAttribute("lang", "fr");
    await userEvent.click(within(w).getByRole("button", { name: "More details" }));
    expect(within(w).getByText("la voiture")).toHaveAttribute("lang", "fr");
    expect(within(w).getByText("The car is fast.")).toHaveAttribute("lang", "en");
    expect(within(w).getByText("play")).toBeInTheDocument();

    const t = card("Le saviez-vous ?");
    await userEvent.click(within(t).getByRole("button", { name: "More details" }));
    expect(within(t).getByText("The Eiffel Tower grows in summer.")).toHaveAttribute("lang", "en");
    expect(within(t).getByText("La tour Eiffel grandit l'été.")).toHaveAttribute("lang", "fr");
  });

  it("reports the interaction once per card, however often it is turned over", async () => {
    await renderPage();
    const w = card("la voiture");
    const button = within(w).getByRole("button", { name: "More details" });
    await userEvent.click(button);
    await userEvent.click(button);
    await userEvent.click(button);
    expect(h.interactWithCard).toHaveBeenCalledTimes(1);
    expect(h.interactWithCard).toHaveBeenCalledWith(1);
  });

  it("reports an interaction that failed again at the next press, and only one at a time", async () => {
    let fail;
    let land;
    h.interactWithCard
      .mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }))
      .mockReturnValueOnce(new Promise((resolve) => { land = resolve; }));
    await renderPage();
    const w = card("la voiture");
    const button = within(w).getByRole("button", { name: "More details" });
    await userEvent.click(button);
    await userEvent.click(button);
    expect(h.interactWithCard).toHaveBeenCalledTimes(1);

    await act(async () => fail(new Error("offline")));
    expect(h.interactWithCard).toHaveBeenCalledTimes(1);
    await userEvent.click(button);
    await userEvent.click(button);
    expect(h.interactWithCard).toHaveBeenCalledTimes(2);

    await act(async () => land({}));
    expect(within(w).getByRole("img", { name: "Already seen" })).toBeInTheDocument();
    await userEvent.click(button);
    expect(h.interactWithCard).toHaveBeenCalledTimes(2);
  });

  it("does not report a card that was already seen", async () => {
    await renderPage();
    await userEvent.click(within(card("Le subjonctif")).getByRole("button", { name: "More details" }));
    expect(h.interactWithCard).not.toHaveBeenCalled();
  });

  it("keeps Generate more as a secondary button with its busy state, then reloads the feed", async () => {
    let finish;
    h.generateMore.mockReturnValue(new Promise((res) => { finish = res; }));
    await renderPage();
    const button = screen.getByRole("button", { name: "Generate more" });
    expect(button).toHaveClass("glass-control");
    await userEvent.click(button);
    const busy = screen.getByRole("button", { name: "Generating…" });
    // Busy, it keeps focus (aria-disabled, not disabled) and sends nothing more.
    expect(busy).toHaveAttribute("aria-disabled", "true");
    expect(busy).not.toBeDisabled();
    expect(busy).toHaveAttribute("aria-busy", "true");
    expect(busy).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(h.generateMore).toHaveBeenCalledTimes(1);
    finish({});
    await waitFor(() => expect(screen.getByRole("button", { name: "Generate more" })).not.toHaveAttribute("aria-disabled"));
    expect(screen.getByRole("button", { name: "Generate more" })).toHaveFocus();
    expect(h.generateMore).toHaveBeenCalledTimes(1);
    expect(h.getFeed).toHaveBeenCalledTimes(2);
  });

  it("says so when generating fails and the button comes back", async () => {
    h.generateMore.mockRejectedValue(new Error("nope"));
    await renderPage();
    await userEvent.click(screen.getByRole("button", { name: "Generate more" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not write new postcards.");
    expect(screen.getByRole("button", { name: "Generate more" })).toBeEnabled();
  });

  it("shows the load-failed message with Retry when the reload after generating fails", async () => {
    await renderPage();
    h.getFeed.mockRejectedValueOnce(new Error("down"));
    await userEvent.click(screen.getByRole("button", { name: "Generate more" }));
    expect(await screen.findByText("We could not load the postcards.")).toBeInTheDocument();
    expect(screen.queryByText(/could not write/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("marks only the cards already opened with the teacher's Vu, named in the interface language", async () => {
    await renderPage();
    expect(within(card("Le subjonctif")).getByRole("img", { name: "Already seen" })).toBeInTheDocument();
    expect(within(card("la voiture")).queryByRole("img", { name: "Already seen" })).not.toBeInTheDocument();
    await userEvent.click(within(card("la voiture")).getByRole("button", { name: "More details" }));
    expect(await within(card("la voiture")).findByRole("img", { name: "Already seen" })).toBeInTheDocument();
  });

  it("names the Vu in French when the interface is French", async () => {
    await i18n.changeLanguage("fr");
    await renderPage();
    expect(within(card("Le subjonctif")).getByRole("img", { name: "Déjà vu" })).toBeInTheDocument();
  });

  it("shows one sentence for an empty feed", async () => {
    feed([]);
    render(<Discover />);
    const empty = await screen.findByText("No postcards yet. Generate more to fill the desk.");
    expect(empty.closest("[data-page-state]")).toHaveAttribute("data-page-state", "empty");
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("shows a message and Retry when the feed fails, and Retry loads it again", async () => {
    h.getFeed.mockRejectedValueOnce(new Error("down"));
    render(<Discover />);
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not load the postcards.");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("list", { name: "Postcards" })).toBeInTheDocument();
  });

  it("uses no emoji and no old surface colours", async () => {
    const { container } = render(<Discover />);
    await screen.findByRole("list", { name: "Postcards" });
    for (const b of screen.getAllByRole("button", { name: "More details" })) await userEvent.click(b);
    expect(container.textContent).not.toMatch(PICTOGRAPH);
    expect(container.innerHTML).not.toMatch(/surface-\d|gradient|shadow-/);
  });
});
