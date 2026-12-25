import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { beforeTense, formsToAsk, writtenForm } from "./conjugation.js";

describe("formsToAsk", () => {
  test("is the server's own list", () => {
    const conjugations = { avoir: { present: ["j'", "tu"] } };
    assert.equal(formsToAsk({ verbs: ["avoir"], tenses: ["present"], conjugations }), conjugations);
    assert.deepEqual(formsToAsk({ verbs: [], tenses: [], conjugations: {} }), {});
  });

  test("is each verb in each tense when an older server names no pronouns", () => {
    const six = ["je", "tu", "il/elle", "nous", "vous", "ils/elles"];
    assert.deepEqual(formsToAsk({ verbs: ["aller"], tenses: ["present"] }), { aller: { present: six } });
    assert.deepEqual(formsToAsk({}), {});
  });
});

describe("beforeTense", () => {
  test("is au, or à l' before a vowel", () => {
    assert.equal(beforeTense("passé composé"), "au ");
    assert.equal(beforeTense("conditionnel présent"), "au ");
    assert.equal(beforeTense("imparfait"), "à l'");
  });
});

describe("writtenForm", () => {
  test("joins j' to its form, once, and leaves the others alone", () => {
    assert.equal(writtenForm("j'", "ai"), "j'ai");
    assert.equal(writtenForm("j'", "j'ai"), "j'ai");
    assert.equal(writtenForm("j'", "J\u2019ai"), "J\u2019ai");
    assert.equal(writtenForm("je", "vais"), "vais");
    assert.equal(writtenForm("nous", "avons"), "avons");
  });
});
