import { describe, it, expect } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";

import QuizBlockV2 from "../QuizBlockV2";

const PAIRS = [
  { left: "le chat", right: "the cat" },
  { left: "le chien", right: "the dog" },
  { left: "la vache", right: "the cow" },
];

const show = (question) =>
  render(<QuizBlockV2 block={{ type: "quiz", questions: [{ kind: "matching", prompt: "Associe", ...question }] }} />);

// The right-hand choices of one row, without the empty one.
const choices = (select) => within(select).getAllByRole("option").slice(1).map((o) => o.textContent);

function answer(...rights) {
  screen.getAllByRole("combobox").forEach((select, i) => {
    const option = within(select).getAllByRole("option").filter((o) => o.textContent === rights[i] && !o.disabled)[0];
    fireEvent.change(select, { target: { value: option.value } });
  });
  fireEvent.click(screen.getByRole("button", { name: "Vérifier" }));
}

describe("the matching question of a chat quiz", () => {
  it("lists its answers in the saved order, the same in every row", () => {
    show({ pairs: PAIRS, order: [2, 0, 1] });
    for (const select of screen.getAllByRole("combobox")) {
      expect(choices(select)).toEqual(["the cow", "the cat", "the dog"]);
    }
  });

  it("names each list by what it is matched with", () => {
    show({ pairs: PAIRS, order: [2, 0, 1] });
    for (const { left } of PAIRS) expect(screen.getByRole("combobox", { name: left })).toBeInTheDocument();
  });

  it("is right when each row has its own pair's answer", () => {
    show({ pairs: PAIRS, order: [2, 0, 1] });
    answer("the cat", "the dog", "the cow");
    expect(screen.getByText("Correct")).toBeInTheDocument();
  });

  it("is wrong when a row has another pair's answer, and shows the right one", () => {
    show({ pairs: PAIRS, order: [2, 0, 1] });
    answer("the dog", "the cat", "the cow");
    expect(screen.getByText("Pas tout à fait")).toBeInTheDocument();
    expect(screen.getByText("↳ the cat")).toBeInTheDocument();
    expect(screen.getByText("↳ the dog")).toBeInTheDocument();
  });

  it("takes either of two equal answers", () => {
    const pairs = [{ left: "chat", right: "le" }, { left: "vache", right: "la" }, { left: "chien", right: "le" }];
    show({ pairs, order: [2, 1, 0] });
    // The first row takes the third pair's "le".
    answer("le", "la", "le");
    expect(screen.getByText("Correct")).toBeInTheDocument();
    expect(screen.queryByText(/↳/)).toBeNull();
  });

  it("lists a question saved without an order, or with a bad one, as it was written", () => {
    for (const order of [undefined, [0, 0, 1], [0, 1], [0, 1, 7]]) {
      const { unmount } = show({ pairs: PAIRS, order });
      expect(choices(screen.getAllByRole("combobox")[0])).toEqual(["the cat", "the dog", "the cow"]);
      unmount();
    }
  });
});
