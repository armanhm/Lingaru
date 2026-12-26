import test from "node:test";
import assert from "node:assert/strict";
import { appSources, hardcodedTexts } from "./hardcoded-text.mjs";

// The same in every language, wherever they stand.
const SAME_EVERYWHERE = new Set([
  "Lingaru", // the name of the app
  "ingaru", // the same, after its drawn L (SideMenu)
  "URL", // the face of the link button in a note's toolbar
  "Tab", // a key
  "Tab ↵", // two keys
  "https://www.youtube.com/watch?v=...", // what an address looks like
]);

const texts = (code) => hardcodedTexts(code).map((found) => found.text);

test("no text of the interface is written in the code", () => {
  const found = appSources().flatMap(({ file, code }) =>
    hardcodedTexts(code, file)
      .filter(({ text }) => !SAME_EVERYWHERE.has(text))
      .map(({ line, text }) => `src/${file}:${line} ${text}`),
  );
  assert.deepEqual(found, [], "put these in src/locales/en.json and fr.json, or mark French on purpose with lang=\"fr\"");
});

test("each exception is still needed", () => {
  const all = new Set(appSources().flatMap(({ code }) => texts(code)));
  assert.deepEqual([...SAME_EVERYWHERE].filter((text) => !all.has(text)), []);
});

test("finds a text, a label, a default and a message", () => {
  assert.deepEqual(texts('const A = () => <p>Good\n  day</p>;'), ["Good day"]);
  assert.deepEqual(texts('const A = ({ ok }) => <p>{ok ? "Juste" : t("no")}</p>;'), ["Juste"]);
  assert.deepEqual(texts("const A = ({ n }) => <p>{`Place ${n}, vide`}</p>;"), ["Place …, vide"]);
  assert.deepEqual(texts('const A = ({ e }) => <img alt="Photo" title={e || "Titre"} />;'), ["Photo", "Titre"]);
  assert.deepEqual(texts('const A = ({ backLabel = "Back" }) => <p>{backLabel}</p>;'), ["Back"]);
  assert.deepEqual(texts('showToast(e.detail || "Not saved.", "error"); setError("Pas trouvé.");'), ["Not saved.", "Pas trouvé."]);
});

test("passes keys, signs, names of styles and French on purpose", () => {
  assert.deepEqual(texts('const A = ({ n }) => <p className="text-fg flex">{t("common.back")} · {n}%</p>;'), []);
  assert.deepEqual(texts('setError("today.speak.empty"); showToast(t("common.saved"), "success");'), []);
  assert.deepEqual(texts('const A = () => <h1 lang="fr"><b>Le Journal</b></h1>;'), []);
  assert.deepEqual(texts('const A = () => <p lang="fr"><b lang="en">News</b></p>;'), ["News"]);
});
