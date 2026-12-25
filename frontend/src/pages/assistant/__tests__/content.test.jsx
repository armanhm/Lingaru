import { describe, it, expect } from "vitest";
import en from "../../../locales/en.json";
import fr from "../../../locales/fr.json";
import {
  MENTION_KEYS,
  findActiveMention,
  parseMentions,
  plainText,
  toIssues,
  withIssues,
} from "../content";

describe("findActiveMention", () => {
  it("finds a mention being typed at the caret", () => {
    expect(findActiveMention("@gra", 4)).toEqual({ start: 0, end: 4, query: "gra" });
    expect(findActiveMention("Bonjour @voc", 12)).toEqual({ start: 8, end: 12, query: "voc" });
  });

  it("returns an empty query right after the @", () => {
    expect(findActiveMention("@", 1)).toEqual({ start: 0, end: 1, query: "" });
    expect(findActiveMention("a @", 3)).toEqual({ start: 2, end: 3, query: "" });
  });

  it("only looks left of the caret", () => {
    expect(findActiveMention("@grammar", 3)).toEqual({ start: 0, end: 3, query: "gr" });
  });

  it("ignores an @ inside a word such as an email", () => {
    expect(findActiveMention("moi@exam", 8)).toBeNull();
  });

  it("returns null once whitespace sits between the @ and the caret", () => {
    expect(findActiveMention("@grammar ", 9)).toBeNull();
    expect(findActiveMention("@a\nb", 4)).toBeNull();
  });

  it("returns null for no caret, empty text, or no @", () => {
    expect(findActiveMention("@gra", null)).toBeNull();
    expect(findActiveMention("@gra", undefined)).toBeNull();
    expect(findActiveMention("", 0)).toBeNull();
    expect(findActiveMention("bonjour", 7)).toBeNull();
  });

  it("works after a newline and with accented text before it", () => {
    expect(findActiveMention("Où est-il ?\n@ex", 15)).toEqual({ start: 12, end: 15, query: "ex" });
  });
});

describe("the mentions", () => {
  it("are the ones the server knows (backend/apps/assistant/mentions.py)", () => {
    expect(MENTION_KEYS).toEqual(["grammar", "correct", "vocab", "conjugate", "translate", "idiom", "culture", "pron", "exam"]);
  });

  it("have a name and a hint in both languages, also for a learner of English", () => {
    for (const { assistant } of [en, fr]) {
      expect(Object.keys(assistant.mentions)).toEqual(MENTION_KEYS);
      for (const copy of Object.values(assistant.mentions)) {
        for (const field of ["label", "hint"]) expect(copy[field]).toMatch(/\S/);
        // What a learner of English reads says nothing of French, but for the translation.
        const forEnglish = copy.hint_en ?? copy.hint;
        if (copy !== assistant.mentions.translate) expect(forEnglish).not.toMatch(/French|France|français|TCF|TEF/);
      }
    }
  });
});

describe("parseMentions", () => {
  it("lists valid agent mentions with their index", () => {
    expect(parseMentions("@grammar explique le subjonctif")).toEqual([{ key: "grammar", index: 0 }]);
    expect(parseMentions("a @vocab b @exam")).toEqual([
      { key: "vocab", index: 2 },
      { key: "exam", index: 11 },
    ]);
  });

  it("is case-insensitive and returns the lowercase key", () => {
    expect(parseMentions("@Grammar")).toEqual([{ key: "grammar", index: 0 }]);
  });

  it("ignores unknown agents, emails and inline @", () => {
    expect(parseMentions("@nobody")).toEqual([]);
    expect(parseMentions("moi@exam.com")).toEqual([]);
    expect(parseMentions("")).toEqual([]);
  });

  it("does not match an agent name glued to more letters, digits or underscore", () => {
    expect(parseMentions("@grammar_x")).toEqual([]);
    expect(parseMentions("@grammar2")).toEqual([]);
    expect(parseMentions("@grammars")).toEqual([]);
  });

  it("does not match an agent name followed by an accented letter", () => {
    expect(parseMentions("@examé")).toEqual([]);
    expect(parseMentions("@grammarité")).toEqual([]);
  });

  it("accepts punctuation right after the name", () => {
    expect(parseMentions("@exam, aide-moi")).toEqual([{ key: "exam", index: 0 }]);
    expect(parseMentions("(@exam)")).toEqual([]); // a paren is not whitespace
  });

  it("finds every agent key", () => {
    for (const key of MENTION_KEYS) expect(parseMentions(`@${key}`)).toEqual([{ key, index: 0 }]);
  });
});

describe("plainText", () => {
  it("strips markdown for text to speech", () => {
    expect(plainText("**gras** et *italique* et ~~barré~~")).toBe("gras et italique et barré");
    expect(plainText("# Titre\n- un\n- deux\n1. trois")).toBe("Titre un deux trois");
    expect(plainText("[lien](http://x.y) ![img](a.png)")).toBe("lien img");
    expect(plainText("avant ```code\nx```  après `inline`")).toBe("avant après inline");
  });

  it("returns empty text for empty input", () => {
    expect(plainText("")).toBe("");
    expect(plainText(null)).toBe("");
    expect(plainText(undefined)).toBe("");
  });

  it("keeps accents and unicode", () => {
    expect(plainText("**Où** est l'été ? « Là »")).toBe("Où est l'été ? « Là »");
  });

  it("copes with unbalanced markers and long input", () => {
    expect(plainText("**ouvert")).toBe("**ouvert");
    expect(plainText("mot ".repeat(5000)).length).toBe(5000 * 4 - 1);
  });
});

describe("corrections", () => {
  const c = { id: 1, original: "je suis alé", corrected: "je suis allé", reason: "deux l" };

  it("maps API corrections to issues", () => {
    expect(toIssues([c])).toEqual([{ id: 1, from: "je suis alé", to: "je suis allé", note: "deux l" }]);
    expect(toIssues(null)).toEqual([]);
    expect(toIssues(undefined)).toEqual([]);
  });

  it("adds issues to a message that has corrections", () => {
    const m = { id: "m", corrections: [c] };
    expect(withIssues(m).issues).toHaveLength(1);
  });

  it("returns other messages as they are", () => {
    const a = { id: "a" };
    const b = { id: "b", corrections: [] };
    const d = { id: "d", corrections: "nope" };
    expect(withIssues(a)).toBe(a);
    expect(withIssues(b)).toBe(b);
    expect(withIssues(d)).toBe(d);
  });
});
