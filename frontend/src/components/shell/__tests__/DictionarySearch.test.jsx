import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import en from "../../../locales/en.json";
import fr from "../../../locales/fr.json";
import i18n from "../../../i18n";

const lookupWord = vi.fn();
vi.mock("../../../api/dictionary", () => ({ lookupWord: (...args) => lookupWord(...args) }));
const authValue = { user: { username: "camille", target_language: "fr" } };
vi.mock("../../../contexts/AuthContext", () => ({ useAuth: () => authValue }));

import DictionarySearch from "../DictionarySearch";

function Where() {
  const { pathname, search } = useLocation();
  return <p data-testid="where">{pathname + search}</p>;
}

function renderIt() {
  return render(
    <MemoryRouter initialEntries={["/news"]}>
      <DictionarySearch />
      <Routes>
        <Route path="*" element={<Where />} />
      </Routes>
    </MemoryRouter>,
  );
}

const ENTRY = {
  word: "maison",
  part_of_speech: "noun",
  definitions: [
    { fr: "Bâtiment où l'on habite.", en: "A building where one lives." },
    { fr: "Famille, foyer.", en: "Household, family." },
  ],
};

describe("DictionarySearch", () => {
  beforeEach(() => {
    lookupWord.mockReset();
    authValue.user.target_language = "fr";
  });

  it("dictionary search opens and links to the full page", async () => {
    const user = userEvent.setup();
    renderIt();
    const button = screen.getByRole("button", { name: en.shell.searchDictionary });
    expect(button).toHaveClass("glass-control");
    await user.click(button);
    const dialog = screen.getByRole("dialog", { name: en.shell.searchDictionary });
    const link = within(dialog).getByRole("link", { name: en.shell.openDictionary });
    expect(link).toHaveAttribute("href", "/dictionary");
    await user.click(link);
    expect(screen.getByTestId("where")).toHaveTextContent("/dictionary");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("searches the dictionary and lists the word with its translations", async () => {
    lookupWord.mockResolvedValue({ data: { result: ENTRY } });
    const user = userEvent.setup();
    renderIt();
    await user.click(screen.getByRole("button", { name: en.shell.searchDictionary }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByRole("searchbox", { name: en.dictionary.searchLabel }), "Maison{Enter}");
    expect(lookupWord).toHaveBeenCalledWith("Maison");
    const result = await within(dialog).findByRole("heading", { name: "maison" });
    expect(result).toHaveAttribute("lang", "fr");
    expect(within(dialog).getByText("Bâtiment où l'on habite.")).toBeInTheDocument();
    expect(within(dialog).getByText("A building where one lives.")).toBeInTheDocument();
    expect(within(dialog).getByText("Household, family.")).toBeInTheDocument();
    // The full page opens on the word.
    expect(within(dialog).getByRole("link", { name: en.shell.openDictionary })).toHaveAttribute(
      "href",
      "/dictionary?word=maison",
    );
  });

  it("puts the English text first for a learner of English", async () => {
    authValue.user.target_language = "en";
    lookupWord.mockResolvedValue({ data: { result: { ...ENTRY, word: "house" } } });
    const user = userEvent.setup();
    renderIt();
    await user.click(screen.getByRole("button", { name: en.shell.searchDictionary }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByRole("searchbox", { name: en.dictionary.searchLabelEn }), "house{Enter}");
    expect(await within(dialog).findByRole("heading", { name: "house" })).toHaveAttribute("lang", "en");
    const items = within(dialog).getAllByRole("listitem");
    expect(items[0].firstChild).toHaveTextContent("A building where one lives.");
  });

  it("says when the word is not found", async () => {
    lookupWord.mockRejectedValue({ response: { status: 404 } });
    const user = userEvent.setup();
    renderIt();
    await user.click(screen.getByRole("button", { name: en.shell.searchDictionary }));
    const dialog = screen.getByRole("dialog");
    await user.type(within(dialog).getByRole("searchbox"), "zzz{Enter}");
    expect(await within(dialog).findByText(en.dictionary.notFound.replace("{{word}}", "zzz"))).toBeInTheDocument();
  });

  it("Escape closes it and focus returns to the button", async () => {
    const user = userEvent.setup();
    renderIt();
    const button = screen.getByRole("button", { name: en.shell.searchDictionary });
    await user.click(button);
    expect(within(screen.getByRole("dialog")).getByRole("searchbox")).toHaveFocus();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  // The field is one of the glass family: a fully rounded glass control as
  // tall as the button beside it, with one focus ring (no offset ring), and
  // the button in the app's primary style.
  it("draws the field as a round glass control, as tall as the primary button, with one focus ring", async () => {
    const user = userEvent.setup();
    renderIt();
    await user.click(screen.getByRole("button", { name: en.shell.searchDictionary }));
    const dialog = screen.getByRole("dialog");
    const field = within(dialog).getByRole("searchbox");
    expect(field).toHaveClass("glass-control", "rounded-full", "h-11", "focus-visible:ring-2");
    expect(field).not.toHaveClass("rounded-md");
    expect(field.className).not.toMatch(/ring-offset/);
    const submit = within(dialog).getByRole("button", { name: en.shell.search });
    expect(submit).toHaveClass("bg-accent", "text-on-accent", "min-h-11");
  });

  // Short placeholders, so they fit the dialog's field in both languages.
  it("uses a short placeholder that names the language being learned", async () => {
    const user = userEvent.setup();
    const { unmount } = renderIt();
    await user.click(screen.getByRole("button", { name: en.shell.searchDictionary }));
    expect(within(screen.getByRole("dialog")).getByRole("searchbox")).toHaveAttribute(
      "placeholder",
      "A French word, like maison",
    );
    unmount();
    authValue.user.target_language = "en";
    renderIt();
    await user.click(screen.getByRole("button", { name: en.shell.searchDictionary }));
    expect(within(screen.getByRole("dialog")).getByRole("searchbox")).toHaveAttribute(
      "placeholder",
      "An English word, like house",
    );
  });

  it("has the placeholders in French, with the same keys", () => {
    expect(fr.dictionary.searchPlaceholderFr).toBe("Un mot français, comme maison");
    expect(fr.dictionary.searchPlaceholderEn).toBe("Un mot anglais, comme house");
    expect(Object.keys(fr.dictionary).sort()).toEqual(Object.keys(en.dictionary).sort());
    for (const text of [fr, en].flatMap((l) => [l.dictionary.searchPlaceholderFr, l.dictionary.searchPlaceholderEn])) {
      expect(text).not.toMatch(/[\u2014\u2026]|\.\.\./);
      expect(text.length).toBeLessThanOrEqual(30);
    }
    expect(i18n.getResource("fr", "translation", "dictionary.searchPlaceholderFr")).toBe(fr.dictionary.searchPlaceholderFr);
  });
});
