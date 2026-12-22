import { useState } from "react";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import i18n from "../../../i18n";
import { WritingPane } from "../WritingPane";

function Held({ initial = "", ...props }) {
  const [value, setValue] = useState(initial);
  return (
    <WritingPane
      value={value}
      onChange={setValue}
      wordMin={3}
      wordMax={5}
      label="Tâche 1"
      saveState="idle"
      {...props}
    />
  );
}

const box = () => screen.getByRole("textbox", { name: "Tâche 1" });

describe("WritingPane", () => {
  beforeEach(() => i18n.changeLanguage("fr"));
  afterEach(() => i18n.changeLanguage("en"));

  it("turns the browser's help off", () => {
    render(<Held />);
    expect(box()).toHaveAttribute("spellcheck", "false");
    expect(box()).toHaveAttribute("autocorrect", "off");
    expect(box()).toHaveAttribute("autocapitalize", "off");
    expect(box()).toHaveAttribute("autocomplete", "off");
    expect(box()).toHaveAttribute("lang", "fr");
    expect(box()).toHaveAttribute("maxlength", "5000");
  });

  it("offers every accent", () => {
    render(<Held />);
    const bar = screen.getByRole("group", { name: "Accents" });
    const chars = [...bar.querySelectorAll("button")].map((b) => b.textContent);
    expect(chars.join(" ")).toBe("é è ê ë à â î ï ô ù û ü ç œ æ « » É À Ç");
  });

  it("inserts an accent at the caret and keeps focus there", () => {
    render(<Held initial="cole et" />);
    box().focus();
    box().setSelectionRange(0, 0);
    fireEvent.click(screen.getByRole("button", { name: "é" }));
    expect(box()).toHaveValue("école et");
    expect(box()).toHaveFocus();
    expect(box().selectionStart).toBe(1);
    expect(box().selectionEnd).toBe(1);
    // The next one follows on from the caret.
    fireEvent.click(screen.getByRole("button", { name: "à" }));
    expect(box()).toHaveValue("éàcole et");
    expect(box().selectionStart).toBe(2);
  });

  it("replaces the selection", () => {
    render(<Held initial="abcd" />);
    box().setSelectionRange(1, 3);
    fireEvent.click(screen.getByRole("button", { name: "ç" }));
    expect(box()).toHaveValue("açd");
    expect(box().selectionStart).toBe(2);
  });

  it("does not take focus from the textarea on mouse down", () => {
    render(<Held />);
    expect(fireEvent.mouseDown(screen.getByRole("button", { name: "é" }))).toBe(false);
  });

  it("does not insert past the limit", () => {
    const full = "a".repeat(5000);
    render(<Held initial={full} />);
    fireEvent.click(screen.getByRole("button", { name: "é" }));
    expect(box()).toHaveValue(full);
  });

  it("can be read only: no typing, no accents", () => {
    render(<Held initial="Bonjour" readOnly />);
    expect(box()).toHaveAttribute("readonly");
    screen.getAllByRole("button").forEach((b) => expect(b).toBeDisabled());
    fireEvent.click(screen.getByRole("button", { name: "é" }));
    expect(box()).toHaveValue("Bonjour");
  });

  it("counts the words and says where they stand", () => {
    render(<Held />);
    expect(screen.getByText("0 mot")).toBeInTheDocument();
    expect(screen.getByText("Encore 3 mots au minimum")).toBeInTheDocument();
    fireEvent.change(box(), { target: { value: "un deux" } });
    expect(screen.getByText("2 mots")).toBeInTheDocument();
    expect(screen.getByText("Encore 1 mot au minimum")).toBeInTheDocument();
    fireEvent.change(box(), { target: { value: "un deux trois" } });
    expect(screen.getByText("Dans la limite")).toBeInTheDocument();
    fireEvent.change(box(), { target: { value: "un deux trois quatre cinq six sept" } });
    expect(screen.getByText("2 mots de trop")).toBeInTheDocument();
    expect(box()).toHaveAccessibleDescription(/7 mots.*2 mots de trop/);
  });

  it.each([
    ["saved", "Enregistré"],
    ["saving", "Enregistrement…"],
    ["retrying", "Pas enregistré, nouvel essai…"],
  ])("shows the %s state in words", (saveState, words) => {
    render(<Held saveState={saveState} />);
    expect(screen.getByText(words)).toBeInTheDocument();
  });

  it("says nothing about saving while idle", () => {
    render(<Held />);
    expect(screen.queryByText(/nregistr/)).not.toBeInTheDocument();
  });

  it("has English copy", async () => {
    await i18n.changeLanguage("en");
    render(<Held initial="one two" saveState="saved" />);
    expect(screen.getByText("2 words")).toBeInTheDocument();
    expect(screen.getByText("1 more word needed")).toBeInTheDocument();
    expect(screen.getByText("Saved")).toBeInTheDocument();
  });
});
