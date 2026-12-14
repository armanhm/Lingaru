import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import en from "../../../locales/en.json";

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
});
