import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../../../i18n";
import en from "../../../../locales/en.json";
import fr from "../../../../locales/fr.json";

vi.mock("../../../AudioPlayButton", () => ({
  default: ({ text, label, showLabel }) => (
    <button type="button" data-audio={text} aria-label={label}>
      {showLabel ? label : "play"}
    </button>
  ),
}));

import { MarkedText, ReadingMeta, ReadingSheet, ReadingTools, WordCard } from "..";

const TEXT =
  "À Lyon, une bibliothèque reste ouverte la nuit.\n\nLes étudiants viennent y réviser au chaud. La bibliothèque est calme.";
const ITEMS = [
  { text: "la bibliothèque", meaning: "the library" },
  { text: "réviser", meaning: "to revise" },
  { text: "absent", meaning: "not in the text" },
];

beforeEach(async () => {
  await i18n.changeLanguage("en");
});

function marked(props = {}) {
  return render(
    <div>
      <button type="button">Before</button>
      <MarkedText text={TEXT} items={ITEMS} lang="fr" meaningLang="en" {...props} />
      <p>Outside</p>
    </div>,
  );
}

describe("MarkedText", () => {
  it("shows the text as written, in paragraphs, with the known words as buttons", () => {
    const { container } = marked();
    const body = container.querySelector('[lang="fr"]');
    const paragraphs = body.querySelectorAll("p");
    expect([...paragraphs].map((p) => p.textContent)).toEqual(TEXT.split("\n\n"));
    // "une bibliothèque" is not "la bibliothèque"; the first "La bibliothèque" (any case) and "réviser"
    // are marked, in the text's order; "absent" is not in the text.
    const words = screen.getAllByRole("button", { name: /bibliothèque|réviser/ });
    expect(words.map((w) => w.textContent)).toEqual(["réviser", "La bibliothèque"]);
    for (const word of words) {
      expect(word).toHaveAttribute("aria-expanded", "false");
      expect(word).toHaveAttribute("tabindex", "0");
      expect(word.className).toMatch(/decoration-dotted/);
    }
  });

  it("a marked word opens its card on Enter and tap; Escape closes and returns focus", async () => {
    const user = userEvent.setup();
    marked();
    const word = screen.getByRole("button", { name: "réviser" });

    // Enter from the keyboard: the card opens and takes focus.
    screen.getByRole("button", { name: "Before" }).focus();
    await user.tab();
    expect(word).toHaveFocus();
    await user.keyboard("{Enter}");
    const card = screen.getByRole("dialog", { name: "réviser" });
    expect(card).toHaveFocus();
    expect(word).toHaveAttribute("aria-expanded", "true");
    expect(word).toHaveAttribute("aria-controls", card.id);
    expect(within(card).getByText("to revise")).toHaveAttribute("lang", "en");
    expect(within(card).getByText("réviser")).toHaveAttribute("lang", "fr");

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(word).toHaveFocus();
    expect(word).toHaveAttribute("aria-expanded", "false");

    // A tap opens it too, and a tap outside closes it and gives focus back.
    await user.click(word);
    expect(screen.getByRole("dialog", { name: "réviser" })).toBeInTheDocument();
    await user.click(screen.getByText("Outside"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(word).toHaveFocus();
  });

  it("Space opens too; a second tap on the word closes; another word switches the card", async () => {
    const user = userEvent.setup();
    marked();
    const first = screen.getByRole("button", { name: "La bibliothèque" });
    const second = screen.getByRole("button", { name: "réviser" });
    first.focus();
    await user.keyboard(" ");
    expect(screen.getByRole("dialog", { name: "la bibliothèque" })).toBeInTheDocument();
    await user.click(first);
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(first);
    await user.click(second);
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.getByRole("dialog", { name: "réviser" })).toBeInTheDocument();
  });

  it("shows the item's own form and meaning, and its action gets the item", async () => {
    const user = userEvent.setup();
    const onClick = vi.fn();
    marked({ action: { label: "Look it up", onClick } });
    await user.click(screen.getByRole("button", { name: "La bibliothèque" }));
    const card = screen.getByRole("dialog", { name: "la bibliothèque" });
    expect(within(card).getByText("the library")).toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "Look it up" }));
    expect(onClick).toHaveBeenCalledWith({ text: "la bibliothèque", meaning: "the library" });
  });

  it("closes when focus leaves the card, without pulling focus back", async () => {
    const user = userEvent.setup();
    marked({ action: { label: "Look it up", onClick: () => {} } });
    await user.click(screen.getByRole("button", { name: "réviser" }));
    await user.tab(); // to the action
    expect(screen.getByRole("button", { name: "Look it up" })).toHaveFocus();
    await user.tab(); // out of the card
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByRole("button", { name: "réviser" })).not.toHaveFocus();
  });

  it("a text with nothing to mark is plain paragraphs", () => {
    render(<MarkedText text={"Un.\n\nDeux."} items={[]} lang="fr" />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("Un.").tagName).toBe("P");
    expect(screen.getByText("Deux.").tagName).toBe("P");
  });

  it("parts paragraphs only on blank lines; a single line break stays inside its paragraph", () => {
    const { container } = render(
      <MarkedText text={"Un vers,\nun autre vers.\n\n\nPuis la prose."} items={[{ text: "autre", meaning: "other" }]} lang="fr" />,
    );
    const paragraphs = [...container.querySelectorAll("p")];
    expect(paragraphs.map((p) => p.textContent)).toEqual(["Un vers,\nun autre vers.", "Puis la prose."]);
    expect(paragraphs[0]).toHaveClass("whitespace-pre-line");
  });
});

describe("MarkedText: where the card goes", () => {
  // jsdom has no layout: give the text, the words and the card boxes.
  const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top });
  let lines;
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function box() {
      if (this.getAttribute("role") === "button") {
        const all = lines;
        return rect(all[0].left, all[0].top, 300, all.at(-1).bottom - all[0].top);
      }
      return rect(40, 100, 600, 400);
    });
    vi.spyOn(HTMLElement.prototype, "getClientRects").mockImplementation(function rects() {
      return this.getAttribute("role") === "button" ? lines : [];
    });
    vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockImplementation(function width() {
      return this.getAttribute("role") === "dialog" ? 200 : 0;
    });
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockImplementation(function height() {
      return this.getAttribute("role") === "dialog" ? 120 : 0;
    });
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(700);
  });
  afterEach(() => vi.restoreAllMocks());

  it("sits under the word, and flips above it near the bottom of the screen", async () => {
    const user = userEvent.setup();
    marked();
    lines = [rect(140, 200, 60, 30)];
    await user.click(screen.getByRole("button", { name: "réviser" }));
    let card = screen.getByRole("dialog");
    expect(card).toHaveAttribute("data-placement", "below");
    expect(card.style.left).toBe("100px");
    expect(card.style.top).toBe("136px"); // 230 - 100 + 6
    await user.keyboard("{Escape}");

    // 610 + 6 + 120 > 700: under would run off the screen, so above.
    lines = [rect(140, 580, 60, 30)];
    await user.click(screen.getByRole("button", { name: "réviser" }));
    card = screen.getByRole("dialog");
    expect(card).toHaveAttribute("data-placement", "above");
    expect(card.style.top).toBe("354px"); // 580 - 100 - 6 - 120
  });

  it("a phrase that wraps: under its last line, or above its first, left and top from the same line", async () => {
    const user = userEvent.setup();
    marked();
    const word = screen.getByRole("button", { name: "La bibliothèque" });
    lines = [rect(500, 200, 120, 30), rect(40, 230, 80, 30)];
    await user.click(word);
    let card = screen.getByRole("dialog");
    expect(card).toHaveAttribute("data-placement", "below");
    expect(card.style.left).toBe("0px");
    expect(card.style.top).toBe("166px"); // 260 - 100 + 6
    await user.keyboard("{Escape}");

    lines = [rect(300, 560, 120, 30), rect(40, 590, 80, 30)];
    await user.click(word);
    card = screen.getByRole("dialog");
    expect(card).toHaveAttribute("data-placement", "above");
    expect(card.style.left).toBe("260px"); // 300 - 40
    expect(card.style.top).toBe("334px"); // 560 - 100 - 6 - 120
  });
});

describe("WordCard", () => {
  it("is a small glass card: the word, its meaning, one action", async () => {
    const onClick = vi.fn();
    render(<WordCard word="emprunter" meaning="to borrow" lang="fr" action={{ label: "Look it up", onClick }} />);
    const card = screen.getByRole("dialog", { name: "emprunter" });
    expect(card).toHaveClass("glass");
    expect(within(card).getByText("to borrow")).toBeInTheDocument();
    fireEvent.click(within(card).getByRole("button", { name: "Look it up" }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("has no action button without an action", () => {
    render(<WordCard word="emprunter" meaning="to borrow" />);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("ReadingSheet and ReadingMeta", () => {
  it("is the near-solid sheet, about 700 px wide, text at 18 px with line height 1.75", () => {
    render(
      <MemoryRouter>
        <ReadingSheet back={{ to: "/news", label: "Back to news" }} meta={<ReadingMeta chips={["Society", "B1", "3 min"]} />} title="Une bibliothèque ouverte">
          <p>Le texte.</p>
        </ReadingSheet>
      </MemoryRouter>,
    );
    const title = screen.getByRole("heading", { level: 1, name: "Une bibliothèque ouverte" });
    const sheet = title.closest("[data-reading-sheet]");
    expect(sheet.className).toMatch(/bg-\(--sheet-fill\)/);
    expect(sheet.className).toMatch(/max-w-\[700px\]/);
    expect(sheet.className).toMatch(/text-\[18px\]/);
    expect(sheet.className).toMatch(/leading-\[1\.75\]/);
    expect(sheet.className).not.toMatch(/(^|\s)glass(\s|$)/);
    expect(screen.getByRole("link", { name: "Back to news" })).toHaveAttribute("href", "/news");
    // Meta on top, then the title, then the text.
    const order = [...sheet.querySelectorAll("[data-reading-meta], h1, p")].map((el) => el.tagName);
    expect(order[0]).toBe("DIV");
    expect(order.indexOf("H1")).toBeLessThan(order.lastIndexOf("P"));
    expect(screen.getAllByText(/^(Society|B1|3 min)$/)).toHaveLength(3);
  });

  it("the title can take focus from code but is not a tab stop", () => {
    const ref = { current: null };
    render(
      <MemoryRouter>
        <ReadingSheet title="Titre" titleRef={ref} />
      </MemoryRouter>,
    );
    expect(ref.current).toBe(screen.getByRole("heading", { level: 1 }));
    expect(ref.current).toHaveAttribute("tabindex", "-1");
  });

  it("ReadingSheet's back link calls back.onClick when given", () => {
    const onClick = vi.fn();
    render(
      <MemoryRouter>
        <ReadingSheet back={{ to: "/my-notes", label: "Back", onClick }} title="Titre" />
      </MemoryRouter>,
    );
    const back = screen.getByRole("link", { name: "Back" });
    expect(back).toHaveAttribute("href", "/my-notes");
    fireEvent.click(back);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("ReadingTools", () => {
  it("listens, and shows the translation when asked", async () => {
    const user = userEvent.setup();
    render(
      <ReadingTools listen={{ text: "Le texte.", label: "Listen to the article" }} translation={{ text: "The text.", lang: "en" }} />,
    );
    const group = screen.getByRole("group", { name: en.reading.tools });
    expect(within(group).getByRole("button", { name: "Listen to the article" })).toHaveAttribute("data-audio", "Le texte.");
    const toggle = within(group).getByRole("button", { name: en.reading.showTranslation });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    const panel = document.getElementById(toggle.getAttribute("aria-controls"));
    expect(panel).not.toBeVisible();
    expect(panel).toHaveAttribute("lang", "en");
    await user.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveAccessibleName(en.reading.hideTranslation);
    expect(panel).toBeVisible();
    expect(panel).toHaveTextContent("The text.");
  });

  it("has French labels with the same keys, and no em-dash", async () => {
    expect(Object.keys(fr.reading).sort()).toEqual(Object.keys(en.reading).sort());
    expect(fr.reading.lookUp).toBe("Cherche-le");
    const dash = String.fromCodePoint(0x2014);
    for (const value of Object.values(fr.reading)) expect(value).not.toContain(dash);
    await i18n.changeLanguage("fr");
    render(<ReadingTools translation={{ text: "The text.", lang: "en" }} />);
    expect(screen.getByRole("group", { name: fr.reading.tools })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: fr.reading.showTranslation })).toBeInTheDocument();
  });
});
