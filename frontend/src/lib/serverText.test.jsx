import { describe, it, expect, afterEach } from "vitest";
import i18n from "../i18n";
import en from "../locales/en.json";
import { errorText, serverText } from "./serverText";

afterEach(() => i18n.changeLanguage("en"));

describe("serverText", () => {
  it("shows the server's own words in an English interface, known or not", () => {
    expect(serverText("This quiz is already completed.")).toBe("This quiz is already completed.");
    expect(serverText("Slow down.")).toBe("Slow down.");
    expect(serverText(["Too common.", "Too short."])).toBe("Too common.");
  });

  it("translates a sentence it knows, with its numbers", async () => {
    await i18n.changeLanguage("fr");
    expect(serverText("This quiz is already completed.")).toBe("Ce quiz est déjà terminé.");
    expect(serverText(["A user with that username already exists."])).toBe("Ce nom d'utilisateur est déjà pris.");
    expect(serverText("Request was throttled. Expected available in 1 second.")).toBe("Trop de demandes. Réessaie dans 1 seconde.");
    expect(serverText("Request was throttled. Expected available in 42 seconds.")).toBe("Trop de demandes. Réessaie dans 42 secondes.");
    expect(serverText("Unsupported file type: .docx. Supported: .pdf, .txt")).toContain(".docx.");
    // A file without an ending, and the two reasons a document has no text.
    expect(serverText("Unsupported file type: .. Supported: .pdf, .txt")).toMatch(/^Ce type de fichier n'est pas accepté\. /);
    expect(serverText("No text could be extracted from the file.")).toBe("Aucun texte n'a pu être extrait du fichier.");
    expect(serverText("Text extraction produced no usable chunks.")).not.toBe("");
  });

  it("leaves a sentence it does not know to the page's own line", async () => {
    await i18n.changeLanguage("fr");
    expect(serverText("Slow down.")).toBe("");
    // The whole sentence, not a part of it.
    expect(serverText("Wrong password. Twice.")).toBe("");
  });

  it("has nothing to say of no message, or one that is no text", () => {
    for (const said of [undefined, null, "", [], {}, { detail: "x" }]) expect(serverText(said)).toBe("");
  });

  it("every sentence has a French one", async () => {
    await i18n.changeLanguage("fr");
    for (const [key, text] of Object.entries(en.serverErrors)) {
      const said = text.replace(/\{\{\w+\}\}/g, key === "throttled_one" ? "1" : "7");
      expect(serverText(said), key).not.toBe("");
      expect(serverText(said), key).not.toBe(said);
    }
  });
});

describe("errorText", () => {
  const failed = (data) => ({ response: { data } });

  it("says what is wrong with the first field that has something, then the detail", () => {
    const said = failed({ detail: "Slow down.", email: ["Enter a valid email address."] });
    expect(errorText(said, "username", "email")).toBe("Enter a valid email address.");
    expect(errorText(said, "username")).toBe("Slow down.");
    expect(errorText(said)).toBe("Slow down.");
  });

  it("passes over a sentence it cannot translate", async () => {
    await i18n.changeLanguage("fr");
    expect(errorText(failed({ email: ["Odd."], detail: "Wrong password." }), "email")).toBe("Mot de passe incorrect.");
  });

  it("has nothing to say without an answer, or for a page that is no JSON", () => {
    for (const err of [undefined, new Error("offline"), failed(undefined), failed("<html>")]) expect(errorText(err)).toBe("");
  });
});
