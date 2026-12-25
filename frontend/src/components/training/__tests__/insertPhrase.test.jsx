import { describe, expect, it } from "vitest";
import { insertPhrase } from "../insertPhrase";

// "|" is the caret.
const put = (marked, phrase) => {
  const at = marked.indexOf("|");
  const { text, caret } = insertPhrase(marked.replace("|", ""), at, phrase);
  return `${text.slice(0, caret)}|${text.slice(caret)}`;
};

describe("insertPhrase", () => {
  it.each([
    ["|", "Ensuite,", "Ensuite, |"],
    ["Salut !|", "Ensuite,", "Salut ! Ensuite, |"],
    ["Salut ! |", "Ensuite,", "Salut ! Ensuite, |"],
    ["Salut !\n|", "Ensuite,", "Salut !\nEnsuite, |"],
    ["Il dort| encore", "alors que", "Il dort alors que |encore"],
    ["Il dort|\nIl mange", "alors que", "Il dort alors que |\nIl mange"],
    ["Il dort|\u00a0!", "encore", "Il dort encore|\u00a0!"],
    ["Il dort |encore", "alors que", "Il dort alors que |encore"],
    ["Il va (|)", "à Lyon", "Il va (à Lyon|)"],
    ["Il pleut|.", "à Lyon", "Il pleut à Lyon|."],
  ])("%s with %s", (before, phrase, after) => {
    expect(put(before, phrase)).toBe(after);
  });
});
