import { useState } from "react";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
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
    const bar = screen.getByRole("toolbar", { name: "Accents" });
    const chars = [...bar.querySelectorAll("button")].map((b) => b.textContent);
    expect(chars.join(" ")).toBe("é è ê ë à â î ï ô ù û ü ç œ æ « » É À Ç");
  });

  it("the accent bar is one tab stop, moved through with the arrows, Home and End", () => {
    render(<Held />);
    const buttons = within(screen.getByRole("toolbar", { name: "Accents" })).getAllByRole("button");
    const stops = () => buttons.filter((b) => b.tabIndex === 0);
    expect(stops()).toEqual([buttons[0]]);
    buttons.slice(1).forEach((b) => expect(b).toHaveAttribute("tabindex", "-1"));
    buttons[0].focus();
    fireEvent.keyDown(buttons[0], { key: "ArrowRight" });
    expect(buttons[1]).toHaveFocus();
    expect(stops()).toEqual([buttons[1]]);
    fireEvent.keyDown(buttons[1], { key: "End" });
    expect(buttons.at(-1)).toHaveFocus();
    fireEvent.keyDown(buttons.at(-1), { key: "ArrowRight" });
    expect(buttons[0]).toHaveFocus();
    fireEvent.keyDown(buttons[0], { key: "ArrowLeft" });
    expect(buttons.at(-1)).toHaveFocus();
    fireEvent.keyDown(buttons.at(-1), { key: "Home" });
    expect(buttons[0]).toHaveFocus();
    expect(stops()).toEqual([buttons[0]]);
  });

  it("an accent from the keyboard goes in at the caret, then the writing has focus", () => {
    render(<Held initial="cole" />);
    box().setSelectionRange(0, 0);
    const bar = screen.getByRole("toolbar", { name: "Accents" });
    const first = within(bar).getAllByRole("button")[0];
    first.focus();
    fireEvent.keyDown(first, { key: "ArrowRight" });
    fireEvent.keyDown(first, { key: "ArrowLeft" });
    fireEvent.click(first);
    expect(box()).toHaveValue("école");
    expect(box()).toHaveFocus();
    expect(box().selectionStart).toBe(1);
  });

  it("an accent that changes nothing leaves no caret move waiting", () => {
    render(<Held initial="école" />);
    box().focus();
    box().setSelectionRange(0, 1);
    fireEvent.click(screen.getByRole("button", { name: "é" }));
    expect(box()).toHaveValue("école");
    expect(box().selectionStart).toBe(1);
    expect(box().selectionEnd).toBe(1);
    // The next change keeps the caret the browser put.
    fireEvent.change(box(), { target: { value: "écoles" } });
    expect(box().selectionStart).toBe(6);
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
    expect(screen.getByRole("status")).toHaveTextContent(words);
  });

  it("says nothing about saving while idle, from a status kept in place", () => {
    const view = render(<Held />);
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("");
    expect(screen.queryByText(/nregistr/)).not.toBeInTheDocument();
    view.rerender(<Held saveState="saving" />);
    expect(screen.getByRole("status")).toBe(status);
    expect(status).toHaveTextContent("Enregistrement…");
    view.rerender(<Held saveState="saved" />);
    expect(screen.getByRole("status")).toBe(status);
    expect(status).toHaveTextContent("Enregistré");
  });

  it("has English copy", async () => {
    await i18n.changeLanguage("en");
    render(<Held initial="one two" saveState="saved" />);
    expect(screen.getByText("2 words")).toBeInTheDocument();
    expect(screen.getByText("1 more word needed")).toBeInTheDocument();
    expect(screen.getByText("Saved")).toBeInTheDocument();
  });
});
