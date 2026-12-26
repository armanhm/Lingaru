import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AnswerChoices } from "../AnswerChoices";

const OPTIONS = ["un", "deux", "trois", "quatre"];

describe("AnswerChoices", () => {
  it("labels the options A to D", () => {
    render(<AnswerChoices name="q" options={OPTIONS} value="" onChange={() => {}} />);
    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(4);
    ["A", "B", "C", "D"].forEach((l, i) => {
      expect(radios[i]).toHaveTextContent(l);
      expect(radios[i]).toHaveTextContent(OPTIONS[i]);
    });
  });

  it("follows value with aria-checked and the pick colour", () => {
    render(<AnswerChoices name="q" options={OPTIONS} value="deux" onChange={() => {}} />);
    const radios = screen.getAllByRole("radio");
    expect(radios.map((r) => r.getAttribute("aria-checked"))).toEqual(["false", "true", "false", "false"]);
    expect(radios[1].className).toContain("bg-exam-pick");
    expect(radios[0].className).not.toContain("bg-exam-pick");
  });

  it("clicks pick", async () => {
    const onChange = vi.fn();
    render(<AnswerChoices name="q" options={OPTIONS} value="" onChange={onChange} />);
    await userEvent.click(screen.getAllByRole("radio")[3]);
    expect(onChange).toHaveBeenCalledWith("quatre");
  });

  it("shows the French signs with their word, and picks the option as written", async () => {
    const onChange = vi.fn();
    render(<AnswerChoices name="q" options={["Il dit : oui", "Non !"]} value="Non !" onChange={onChange} />);
    const [first, second] = screen.getAllByRole("radio");
    expect(first.textContent).toContain("Il dit\u00a0: oui");
    expect(second).toHaveAttribute("aria-checked", "true");
    await userEvent.click(first);
    expect(onChange).toHaveBeenCalledWith("Il dit : oui");
  });

  it("renders four options and warns with the count only for more", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    render(<AnswerChoices name="q" options={[...OPTIONS, "cinq", "six"]} value="" onChange={() => {}} />);
    expect(screen.getAllByRole("radio")).toHaveLength(4);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0].join(" ")).not.toMatch(/cinq|six/);
    warn.mockRestore();
  });

  it("with pageKeys, a letter picks from page focus, any case", async () => {
    const onChange = vi.fn();
    render(<AnswerChoices name="q" options={OPTIONS} value="" onChange={onChange} pageKeys />);
    await userEvent.keyboard("c");
    expect(onChange).toHaveBeenLastCalledWith("trois");
    await userEvent.keyboard("D");
    expect(onChange).toHaveBeenLastCalledWith("quatre");
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("with pageKeys, a letter does nothing while a text field is focused", async () => {
    const onChange = vi.fn();
    render(
      <>
        <input aria-label="note" />
        <AnswerChoices name="q" options={OPTIONS} value="" onChange={onChange} pageKeys />
      </>,
    );
    screen.getByLabelText("note").focus();
    await userEvent.keyboard("b");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("without pageKeys, page focus does nothing", async () => {
    const onChange = vi.fn();
    render(<AnswerChoices name="q" options={OPTIONS} value="" onChange={onChange} />);
    await userEvent.keyboard("c");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("two groups: page focus changes neither, group focus changes only its own", async () => {
    const one = vi.fn();
    const two = vi.fn();
    render(
      <>
        <AnswerChoices name="q1" options={OPTIONS} value="" onChange={one} />
        <AnswerChoices name="q2" options={OPTIONS} value="" onChange={two} />
      </>,
    );
    await userEvent.keyboard("c");
    expect(one).not.toHaveBeenCalled();
    expect(two).not.toHaveBeenCalled();
    screen.getAllByRole("radio")[4].focus();
    await userEvent.keyboard("c");
    expect(one).not.toHaveBeenCalled();
    expect(two).toHaveBeenCalledWith("trois");
  });

  it("arrow keys move between the options", async () => {
    const onChange = vi.fn();
    render(<AnswerChoices name="q" options={OPTIONS} value="un" onChange={onChange} />);
    const radios = screen.getAllByRole("radio");
    radios[0].focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(radios[1]).toHaveFocus();
    expect(onChange).toHaveBeenLastCalledWith("deux");
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(radios[3]).toHaveFocus();
  });

  it("Enter on an option neither picks nor is swallowed from the page", async () => {
    const onChange = vi.fn();
    const onPageKey = vi.fn();
    document.addEventListener("keydown", onPageKey);
    render(<AnswerChoices name="q" options={OPTIONS} value="" onChange={onChange} />);
    screen.getAllByRole("radio")[0].focus();
    await userEvent.keyboard("{Enter}");
    expect(onChange).not.toHaveBeenCalled();
    expect(onPageKey).toHaveBeenCalled();
    document.removeEventListener("keydown", onPageKey);
  });

  it("does nothing when disabled", async () => {
    const onChange = vi.fn();
    render(<AnswerChoices name="q" options={OPTIONS} value="" onChange={onChange} disabled pageKeys />);
    await userEvent.keyboard("a");
    await userEvent.click(screen.getAllByRole("radio")[0]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("names the group by its label, keeping name for the radios", () => {
    render(<AnswerChoices name="q1" label="Où est Léa ?" options={OPTIONS} value="" onChange={() => {}} />);
    expect(screen.getByRole("radiogroup", { name: "Où est Léa ?" })).toBeInTheDocument();
  });

  it("with pageKeys, ignores keys typed inside a dialog", async () => {
    const onChange = vi.fn();
    render(
      <>
        <AnswerChoices name="q" options={OPTIONS} value="" onChange={onChange} pageKeys />
        <div role="dialog" aria-label="Confirmer">
          <button>Continuer</button>
        </div>
      </>,
    );
    screen.getByRole("button", { name: "Continuer" }).focus();
    await userEvent.keyboard("c");
    expect(onChange).not.toHaveBeenCalled();
  });
});
