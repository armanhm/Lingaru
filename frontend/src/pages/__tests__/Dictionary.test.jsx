import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { shellRoute } from "../../test/routeTable";
import i18n from "../../i18n";

const h = vi.hoisted(() => ({
  lookupWord: vi.fn(),
  conjugateVerb: vi.fn(),
  user: { target_language: "fr" },
}));
vi.mock("../../api/dictionary", () => ({ lookupWord: h.lookupWord, conjugateVerb: h.conjugateVerb }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("../../components/AudioPlayButton", () => ({
  default: ({ text }) => <button type="button" aria-label={`Listen to "${text}"`} />,
}));

import Dictionary from "../dictionary";

const ENTRY = {
  word: "bonjour",
  part_of_speech: "interjection",
  gender: "null",
  register: "informal",
  definitions: [
    { fr: "Salutation de la journee.", en: "A greeting used during the day." },
    { fr: "Formule de politesse.", en: "A polite formula." },
  ],
  examples: [{ fr: "Bonjour, madame.", en: "Hello, madam." }],
  synonyms: ["salut", "coucou"],
  antonyms: ["adieu"],
  etymology: "From bon and jour.",
};

const VERB = {
  verb: "parler",
  auxiliary: "avoir",
  past_participle: "parle",
  present_participle: "parlant",
  tenses: {
    "Présent": { je: "parle", tu: "parles" },
    Imparfait: { je: "parlais", tu: "parlais" },
  },
};

function renderPage(url = "/dictionary") {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/dictionary" element={<Dictionary />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  h.user = { target_language: "fr" };
  h.lookupWord.mockResolvedValue({ data: { result: structuredClone(ENTRY) } });
  h.conjugateVerb.mockResolvedValue({ data: { result: structuredClone(VERB) } });
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("Dictionary", () => {
  it("sits on the sky as a Reading page", () => {
    expect(shellRoute("dictionary")).toEqual({ element: "<Surface sky><Dictionary /></Surface>", inGroup: false });
  });

  it("draws one reading sheet around the tabs", async () => {
    const { container } = renderPage("/dictionary?word=bonjour");
    const sheets = container.querySelectorAll("[data-reading-sheet]");
    expect(sheets).toHaveLength(1);
    expect(sheets[0]).toContainElement(screen.getByRole("tablist", { name: "Dictionary" }));
    expect(sheets[0]).toContainElement(screen.getByRole("search"));
    // The word, once found, is the page's one h1, in the reading title's type
    // and with its play button beside it.
    const title = await screen.findByRole("heading", { level: 1, name: "bonjour" });
    expect(sheets[0]).toContainElement(title);
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(title).toHaveAttribute("tabindex", "-1");
    expect(title).toHaveClass("text-[28px]", "sm:text-[32px]", "font-semibold");
    expect(title.parentElement).toContainElement(screen.getByRole("button", { name: 'Listen to "bonjour"' }));
  });

  it("announces the lookup as a status inside the sheet", async () => {
    let answer;
    h.lookupWord.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const { container } = renderPage("/dictionary?word=zzz");
    const sheet = container.querySelector("[data-reading-sheet]");
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Looking up word…");
    expect(status).toHaveAttribute("data-page-state", "loading");
    expect(sheet).toContainElement(status);

    answer({ data: { result: null } });
    const missing = await screen.findByText("We could not find \"zzz\".");
    expect(missing.closest("[data-page-state]")).toHaveAttribute("data-page-state", "empty");
    expect(missing.closest("[role=status]")).not.toBeNull();
    expect(sheet).toContainElement(missing);
  });

  it("shows a failure as the page's error state inside the sheet, with Retry only when it can retry", async () => {
    h.lookupWord.mockRejectedValueOnce(new Error("x"));
    const { container, unmount } = renderPage("/dictionary?word=bonjour");
    const alert = await screen.findByRole("alert");
    expect(alert.closest("[data-page-state]")).toHaveAttribute("data-page-state", "error");
    expect(container.querySelector("[data-reading-sheet]")).toContainElement(alert);
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    unmount();

    h.lookupWord.mockRejectedValueOnce({ response: { status: 400, data: { detail: "word is too long." } } });
    renderPage("/dictionary?word=bonjour");
    const refused = await screen.findByRole("alert");
    expect(refused).toHaveTextContent("word is too long.");
    expect(refused.closest("[data-page-state]")).toHaveAttribute("data-page-state", "error");
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("sets the verb as the reading title in the conjugator, with its play button beside it", async () => {
    const { container } = renderPage("/dictionary?tab=conjugator&verb=parler");
    const title = await screen.findByRole("heading", { level: 1, name: "parler" });
    expect(container.querySelector("[data-reading-sheet]")).toContainElement(title);
    expect(title).toHaveClass("text-[28px]", "sm:text-[32px]");
    expect(title.parentElement).toContainElement(screen.getByRole("button", { name: 'Listen to "parler"' }));
  });

  it("has the search field at the top of the sheet and searches only on submit", async () => {
    renderPage();
    const field = screen.getByRole("textbox");
    await userEvent.type(field, "bonjour");
    expect(h.lookupWord).not.toHaveBeenCalled();
    await userEvent.type(field, "{Enter}");
    expect(h.lookupWord).toHaveBeenCalledWith("bonjour");
    expect(await screen.findByRole("heading", { level: 1, name: "bonjour" })).toBeInTheDocument();
  });

  it("searches with the button too, and the button is off while the field is empty", async () => {
    renderPage();
    const button = screen.getByRole("button", { name: "Search" });
    expect(button).toBeDisabled();
    await userEvent.type(screen.getByRole("textbox"), "joie");
    await userEvent.click(button);
    expect(h.lookupWord).toHaveBeenCalledWith("joie");
  });

  it("searches ?word= on load", async () => {
    renderPage("/dictionary?word=bonjour");
    expect(await screen.findByRole("heading", { level: 1, name: "bonjour" })).toBeInTheDocument();
    expect(h.lookupWord).toHaveBeenCalledWith("bonjour");
    expect(screen.getByRole("textbox")).toHaveValue("bonjour");
  });

  it("has the tabs Dictionary and Conjugator, and ?tab=conjugator selects the second", async () => {
    const { unmount } = renderPage();
    expect(screen.getByRole("tab", { name: "Dictionary" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Conjugator" })).toHaveAttribute("aria-selected", "false");
    unmount();
    renderPage("/dictionary?tab=conjugator");
    expect(screen.getByRole("tab", { name: "Conjugator" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("textbox", { name: "French verb to conjugate" })).toBeInTheDocument();
  });

  it("?verb= in the address opens the conjugator and conjugates it", async () => {
    renderPage("/dictionary?verb=aller");
    expect(screen.getByRole("tab", { name: "Conjugator" })).toHaveAttribute("aria-selected", "true");
    await waitFor(() => expect(screen.getByRole("textbox", { name: "French verb to conjugate" })).toHaveValue("aller"));
  });

  it("switches to the conjugator when its tab is chosen", async () => {
    renderPage();
    await userEvent.click(screen.getByRole("tab", { name: "Conjugator" }));
    expect(screen.getByRole("tab", { name: "Conjugator" })).toHaveAttribute("aria-selected", "true");
  });

  it("offers quick picks as plain links that search", async () => {
    renderPage();
    const link = screen.getByRole("link", { name: "amour" });
    expect(link).toHaveAttribute("lang", "fr");
    await userEvent.click(link);
    expect(h.lookupWord).toHaveBeenCalledWith("amour");
    expect(screen.getByRole("textbox")).toHaveValue("amour");
    expect(screen.queryByRole("button", { name: "amour" })).not.toBeInTheDocument();
  });

  it("shows an entry: the word as the title, notes, numbered definitions, examples, synonyms, antonyms and etymology", async () => {
    renderPage("/dictionary?word=bonjour");
    expect(await screen.findByRole("heading", { level: 1, name: "bonjour" })).toBeInTheDocument();
    expect(screen.getByText("interjection")).toBeInTheDocument();
    expect(screen.getByText("informal")).toBeInTheDocument();
    expect(screen.queryByText("null")).not.toBeInTheDocument();

    const list = screen.getByText("Salutation de la journee.").closest("ol");
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("A greeting used during the day.");

    const example = screen.getByText("Bonjour, madame.");
    expect(example).toHaveAttribute("lang", "fr");
    expect(example.nextElementSibling).toHaveTextContent("Hello, madam.");

    expect(screen.getByRole("heading", { name: "Synonyms" })).toBeInTheDocument();
    expect(screen.getByText("salut, coucou")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Antonyms" })).toBeInTheDocument();
    expect(screen.getByText("adieu")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Etymology" })).toBeInTheDocument();
    expect(screen.getByText("From bon and jour.")).toHaveClass("text-fg-2");
  });

  it("keeps the French signs of a definition with their word, and the English as written", async () => {
    const definitions = [{ fr: "Salutation : « bonjour »", en: "Greeting : hello" }];
    h.lookupWord.mockResolvedValue({ data: { result: { ...ENTRY, definitions } } });
    renderPage("/dictionary?word=bonjour");
    expect((await screen.findByText(definitions[0].fr)).textContent).toBe("Salutation\u00a0: «\u00a0bonjour\u00a0»");
    expect(screen.getByText(definitions[0].en).textContent).toBe("Greeting : hello");
  });

  it("shows the gender as a note", async () => {
    h.lookupWord.mockResolvedValue({ data: { result: { ...ENTRY, word: "maison", part_of_speech: "noun", gender: "feminine" } } });
    renderPage("/dictionary?word=maison");
    expect(await screen.findByText("fem.")).toBeInTheDocument();
  });

  it("swaps definitions and examples for a learner of English", async () => {
    h.user = { target_language: "en" };
    renderPage("/dictionary?word=hello");
    const en = await screen.findByText("A greeting used during the day.");
    expect(en).toHaveAttribute("lang", "en");
    expect(en.nextElementSibling).toHaveTextContent("Salutation de la journee.");
    const example = screen.getByText("Hello, madam.");
    expect(example).toHaveAttribute("lang", "en");
    expect(example.nextElementSibling).toHaveTextContent("Bonjour, madame.");
  });

  it("links a verb to its conjugation", async () => {
    h.lookupWord.mockResolvedValue({ data: { result: { ...ENTRY, word: "parler", part_of_speech: "verb" } } });
    renderPage("/dictionary?word=parler");
    await userEvent.click(await screen.findByRole("link", { name: "Conjugate \"parler\"" }));
    expect(h.conjugateVerb).toHaveBeenCalledWith("parler");
    expect(await screen.findByRole("heading", { level: 1, name: "parler" })).toBeInTheDocument();
  });

  it("shows the conjugator: auxiliary, participles and the selected tense as a table with a play button per form", async () => {
    renderPage("/dictionary?tab=conjugator");
    await userEvent.type(screen.getByRole("textbox"), "parler{Enter}");
    expect(h.conjugateVerb).toHaveBeenCalledWith("parler");
    expect(await screen.findByRole("heading", { level: 1, name: "parler" })).toBeInTheDocument();
    expect(screen.getByText("avoir")).toBeInTheDocument();
    expect(screen.getByText("parlant")).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "Présent" });
    expect(within(table).getByText("parles")).toBeInTheDocument();
    expect(within(table).getAllByRole("button")).toHaveLength(2);

    const imparfait = screen.getByRole("button", { name: "Imparfait" });
    expect(imparfait).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(imparfait);
    expect(imparfait).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("table", { name: "Imparfait" })).toBeInTheDocument();
    expect(screen.getAllByRole("table")).toHaveLength(1);
  });

  it("shows every tense stacked when the overview is on, and the selected one again when it is off", async () => {
    renderPage("/dictionary?tab=conjugator&verb=parler");
    const toggle = await screen.findByRole("button", { name: "Show all tenses at once" });
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(screen.getByRole("button", { name: "Imparfait" }));
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByRole("table")).toHaveLength(2);
    expect(screen.getByRole("table", { name: "Présent" })).toBeInTheDocument();
    expect(screen.getByRole("table", { name: "Imparfait" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Présent" })).toBeInTheDocument();
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(screen.getByRole("table", { name: "Imparfait" })).toBeInTheDocument();
  });

  it("lists the persons in grammatical order whatever order the cached table has", async () => {
    // PostgreSQL jsonb stores shorter keys first, so a cached table comes back
    // as j', tu, nous, vous, il/elle, ils/elles. Unknown keys go last, in order.
    h.conjugateVerb.mockResolvedValue({
      data: {
        result: {
          verb: "avoir",
          tenses: {
            "Présent": { "j'": "ai", tu: "as", on: "a", nous: "avons", vous: "avez", "il/elle": "a", "ils/elles": "ont" },
            "Subjonctif présent": {
              "que j'": "aie",
              "que tu": "aies",
              "que nous": "ayons",
              "que vous": "ayez",
              "qu'il/elle": "ait",
              "qu’ils/elles": "aient",
            },
          },
        },
      },
    });
    renderPage("/dictionary?tab=conjugator&verb=avoir");
    await userEvent.click(await screen.findByRole("button", { name: "Show all tenses at once" }));

    const persons = (name) =>
      within(screen.getByRole("table", { name })).getAllByRole("rowheader").map((th) => th.textContent);
    expect(persons("Présent")).toEqual(["j'", "tu", "il/elle", "nous", "vous", "ils/elles", "on"]);
    expect(persons("Subjonctif présent")).toEqual([
      "que j'",
      "que tu",
      "qu'il/elle",
      "que nous",
      "que vous",
      "qu’ils/elles",
    ]);
  });

  it("shows the imperative as the forms alone, in order, and plays the form alone", async () => {
    h.conjugateVerb.mockResolvedValue({
      data: { result: { verb: "parler", tenses: { "Impératif": { tu: "parle", nous: "parlons", vous: "parlez" } } } },
    });
    renderPage("/dictionary?tab=conjugator&verb=parler");

    const table = await screen.findByRole("table", { name: "Impératif" });
    const cells = within(table).getAllByRole("cell").map((td) => td.textContent);
    expect(cells).toEqual(["parle", "parlons", "parlez"]);
    expect(within(table).queryByText("tu parle")).not.toBeInTheDocument();
    expect(within(table).getByRole("button", { name: 'Listen to "parle"' })).toBeInTheDocument();
    // The person stays available to screen readers as the row header.
    expect(within(table).getAllByRole("rowheader").map((th) => th.textContent)).toEqual(["tu", "nous", "vous"]);
    for (const th of within(table).getAllByRole("rowheader")) {
      expect(th).not.toHaveClass("sr-only");
      expect(th.firstElementChild).toHaveClass("sr-only");
    }
  });

  it("offers common verbs as links in the conjugator", async () => {
    renderPage("/dictionary?tab=conjugator");
    await userEvent.click(screen.getByRole("link", { name: "être" }));
    expect(h.conjugateVerb).toHaveBeenCalledWith("être");
  });

  it("says one sentence when a word is not found", async () => {
    h.lookupWord.mockResolvedValue({ data: { result: null } });
    renderPage("/dictionary?word=zzz");
    expect(await screen.findByText("We could not find \"zzz\".")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("says not found for an HTTP 404", async () => {
    h.lookupWord.mockRejectedValue({ response: { status: 404, data: { detail: "Not found." } } });
    renderPage("/dictionary?word=zzzz");
    expect(await screen.findByText("We could not find \"zzzz\".")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("offers Retry, with the generic message, for the backend's parse failure (502)", async () => {
    h.lookupWord.mockRejectedValue({
      response: { status: 502, data: { detail: "Could not parse dictionary response. Try again." } },
    });
    renderPage("/dictionary?word=zzzz");
    expect(await screen.findByRole("alert")).toHaveTextContent("The lookup failed.");
    expect(screen.queryByText(/Could not parse/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("keeps Retry for any other 502", async () => {
    h.lookupWord.mockRejectedValue({
      response: { status: 502, data: { detail: "Dictionary lookup failed. Please try again." } },
    });
    renderPage("/dictionary?word=bonjour");
    expect(await screen.findByRole("alert")).toHaveTextContent("The lookup failed.");
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("shows the server's message for a 400, with no Retry", async () => {
    h.lookupWord.mockRejectedValue({ response: { status: 400, data: { detail: "word is too long." } } });
    renderPage("/dictionary?word=bonjour");
    expect(await screen.findByRole("alert")).toHaveTextContent("word is too long.");
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("leaves Ctrl, Cmd, Shift and middle clicks on links to the browser", async () => {
    renderPage();
    const link = screen.getByRole("link", { name: "amour" });
    expect(link).toHaveAttribute("href", "/dictionary?word=amour");
    for (const mod of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }]) {
      fireEvent.click(link, mod);
    }
    // A middle click is not a primary button press.
    fireEvent.click(link, { button: 1 });
    expect(h.lookupWord).not.toHaveBeenCalled();
  });

  it("moves focus to the result's title after a quick pick", async () => {
    renderPage();
    await userEvent.click(screen.getByRole("link", { name: "amour" }));
    expect(await screen.findByRole("heading", { level: 1, name: "bonjour" })).toHaveFocus();
  });

  it("moves focus to the title after the Conjugate link", async () => {
    h.lookupWord.mockResolvedValue({ data: { result: { ...ENTRY, word: "parler", part_of_speech: "verb" } } });
    renderPage("/dictionary?word=parler");
    await userEvent.click(await screen.findByRole("link", { name: "Conjugate \"parler\"" }));
    expect(await screen.findByRole("heading", { level: 1, name: "parler" })).toHaveFocus();
  });

  it("moves focus to the search field when a quick pick finds nothing", async () => {
    h.lookupWord.mockResolvedValue({ data: { result: null } });
    renderPage();
    await userEvent.click(screen.getByRole("link", { name: "amour" }));
    await screen.findByText("We could not find \"amour\".");
    expect(screen.getByRole("textbox")).toHaveFocus();
  });

  it("shows a message and Retry when the request fails", async () => {
    h.lookupWord.mockRejectedValueOnce(new Error("x"));
    renderPage("/dictionary?word=bonjour");
    expect(await screen.findByRole("alert")).toHaveTextContent("The lookup failed.");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { level: 1, name: "bonjour" })).toBeInTheDocument();
    expect(h.lookupWord).toHaveBeenCalledTimes(2);
  });

  it("returns focus to the message when Retry fails again", async () => {
    h.lookupWord.mockRejectedValue(new Error("x"));
    renderPage("/dictionary?word=bonjour");
    await userEvent.click(await screen.findByRole("button", { name: "Retry" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveFocus();
  });

  it("shows a message and Retry when a conjugation fails", async () => {
    h.conjugateVerb.mockRejectedValueOnce(new Error("x"));
    renderPage("/dictionary?tab=conjugator&verb=parler");
    expect(await screen.findByRole("alert")).toHaveTextContent("The conjugation failed.");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { level: 1, name: "parler" })).toBeInTheDocument();
  });

  it("says conjugation is coming for a learner of English, with a link to the assistant", async () => {
    h.user = { target_language: "en" };
    renderPage("/dictionary?tab=conjugator");
    expect(screen.getByText("Coming soon for English")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open assistant" })).toHaveAttribute("href", "/assistant");
  });

  it("has no emoji", async () => {
    const { container } = renderPage("/dictionary?word=bonjour");
    await screen.findByRole("heading", { level: 1, name: "bonjour" });
    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
    await userEvent.click(screen.getByRole("tab", { name: "Conjugator" }));
    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});
