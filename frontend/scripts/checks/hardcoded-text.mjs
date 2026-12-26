// Finds texts of the interface written in the code instead of in the locales
// (src/locales): the text of an element, a label of it (aria-label, title,
// placeholder, alt, ...) and a sentence given to a toast or an error. It reads
// the syntax tree with ESLint's own parser. What stands in an element with
// lang="fr" is French on purpose and passes. A word in a plain table
// ({ label: "Mot" }) is not seen. hardcoded-text.test.mjs keeps the count at 0.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { Linter } from "eslint";

export const SRC = join(dirname(fileURLToPath(import.meta.url)), "../../src");

// Not the interface of the app: tests, the kit gallery and what they use.
const LEFT_OUT = new Set(["__tests__", "test", "kit"]);

const LABEL = /^(aria-(label|description|roledescription|valuetext|placeholder)|title|subtitle|heading|eyebrow|placeholder|alt|label|message|\w+(Label|Title|Text|Message|Placeholder|Hint))$/;
const SAYS = /^(showToast|toast|alert|confirm|set\w*(Error|Message|Problem))$/;
const WORD = /\p{L}{2,}/u;
const SENTENCE = /\p{L}[\p{P}]*\s+\p{L}/u;

// The strings an expression can become, as [node, text].
function strings(node) {
  switch (node?.type) {
    case "Literal":
      return typeof node.value === "string" ? [[node, node.value]] : [];
    case "TemplateLiteral":
      return [[node, node.quasis.map((q) => q.value.cooked).join("…")], ...node.expressions.flatMap(strings)];
    case "ConditionalExpression":
      return [...strings(node.consequent), ...strings(node.alternate)];
    case "LogicalExpression":
      return [...strings(node.left), ...strings(node.right)];
    case "BinaryExpression":
      return node.operator === "+" ? [...strings(node.left), ...strings(node.right)] : [];
    case "JSXExpressionContainer":
      return strings(node.expression);
    default:
      return [];
  }
}

function isMarkedFrench(node) {
  for (let up = node; up; up = up.parent) {
    const attributes = up.type === "JSXElement" ? up.openingElement.attributes : [];
    const lang = attributes.find((a) => a.name?.name === "lang");
    if (lang) return lang.value?.value === "fr";
  }
  return false;
}

const rule = {
  create(context) {
    const report = (found, test = WORD) => {
      for (const [node, text] of found) {
        if (test.test(text) && !isMarkedFrench(node)) context.report({ node, message: text.trim().replace(/\s+/g, " ") });
      }
    };
    return {
      JSXText: (node) => report([[node, node.value]]),
      JSXExpressionContainer(node) {
        if (node.parent.type !== "JSXAttribute") report(strings(node.expression));
      },
      JSXAttribute(node) {
        if (LABEL.test(node.name.name)) report(strings(node.value));
      },
      // A default of a prop: ({ backLabel = "Back" }) => ...
      AssignmentPattern(node) {
        if (LABEL.test(node.left.name)) report(strings(node.right));
      },
      CallExpression(node) {
        if (SAYS.test(node.callee.name ?? node.callee.property?.name)) report(node.arguments.flatMap(strings), SENTENCE);
      },
    };
  },
};

const linter = new Linter();
const config = {
  files: ["**/*.{js,jsx}"],
  languageOptions: { ecmaVersion: "latest", sourceType: "module", parserOptions: { ecmaFeatures: { jsx: true } } },
  linterOptions: { reportUnusedDisableDirectives: "off", noInlineConfig: true },
  plugins: { i18n: { rules: { hardcoded: rule } } },
  rules: { "i18n/hardcoded": "error" },
};

/** The hard-coded texts of one file, as { line, text }. */
export function hardcodedTexts(code, filename = "file.jsx") {
  const messages = linter.verify(code, config, { filename });
  const broken = messages.find((m) => m.fatal);
  if (broken) throw new Error(`${filename}:${broken.line} ${broken.message}`);
  // Without a rule: notes on the eslint-disable comments, which count for nothing here.
  return messages.filter((m) => m.ruleId).map(({ line, message }) => ({ line, text: message }));
}

/** Every source file of the app, as { file, code }, `file` from src/. */
export function appSources(folder = SRC) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.isDirectory()) return LEFT_OUT.has(entry.name) ? [] : appSources(path);
    if (!/\.jsx?$/.test(entry.name) || /\.test\.jsx?$/.test(entry.name)) return [];
    return [{ file: relative(SRC, path).replaceAll("\\", "/"), code: readFileSync(path, "utf8") }];
  });
}
