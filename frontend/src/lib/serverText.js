import i18n from "../i18n";

/*
 * What the server says of an error, for a page to show. The server writes
 * English only. An English interface shows its words as they are; any other
 * one shows the translation of a sentence it knows, and "" for one it does
 * not, so that the page's own line takes its place:
 *
 *   errorText(err) || t("practice.quiz.startError")
 *
 * The sentences are `serverErrors` in the locales: in en.json as the server
 * (or Django REST framework) writes them, with {{name}} for what changes.
 */
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

let patterns;
function known() {
  patterns ??= Object.entries(i18n.getResource("en", "translation", "serverErrors")).map(([key, text]) => ({
    key: key.replace(/_(one|other)$/, ""),
    pattern: new RegExp(`^${text.split(/\{\{(\w+)\}\}/).map((part, i) => (i % 2 ? `(?<${part}>.+)` : escape(part))).join("")}$`),
  }));
  return patterns;
}

export function serverText(said) {
  const text = Array.isArray(said) ? said[0] : said;
  if (typeof text !== "string" || !text) return "";
  if ((i18n.resolvedLanguage || "en") === "en") return text;
  for (const { key, pattern } of known()) {
    const found = pattern.exec(text);
    if (!found) continue;
    const values = { ...found.groups };
    if (values.count) values.count = Number(values.count);
    return i18n.t(`serverErrors.${key}`, values);
  }
  return "";
}

// What the server says of a failed request: the first of these fields it has
// something to say of, else its `detail`; "" when there is nothing to show.
export function errorText(err, ...fields) {
  const said = err?.response?.data;
  return [...fields, "detail"].map((name) => serverText(said?.[name])).find(Boolean) || "";
}
