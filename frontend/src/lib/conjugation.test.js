import { describe, it, expect } from "vitest";
import { formsToAsk, writtenForm } from "./conjugation";

describe("formsToAsk", () => {
  it("is the server's own list", () => {
    const conjugations = { avoir: { present: ["j'", "tu"] } };
    expect(formsToAsk({ verbs: ["avoir"], tenses: ["present"], conjugations })).toBe(conjugations);
    expect(formsToAsk({ verbs: [], tenses: [], conjugations: {} })).toEqual({});
  });

  it("is each verb in each tense when an older server names no pronouns", () => {
    const six = ["je", "tu", "il/elle", "nous", "vous", "ils/elles"];
    expect(formsToAsk({ verbs: ["aller"], tenses: ["present"] })).toEqual({ aller: { present: six } });
    expect(formsToAsk({})).toEqual({});
  });
});

describe("writtenForm", () => {
  it("joins j' to its form, once, and leaves the others alone", () => {
    expect(writtenForm("j'", "ai")).toBe("j'ai");
    expect(writtenForm("j'", "j'ai")).toBe("j'ai");
    expect(writtenForm("j'", "J\u2019ai")).toBe("J\u2019ai");
    expect(writtenForm("je", "vais")).toBe("vais");
    expect(writtenForm("nous", "avons")).toBe("avons");
  });
});
