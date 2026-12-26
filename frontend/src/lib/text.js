// Text helpers shared by the games and the quiz builder.

export function stripAccents(s) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

// The games' "same word" rule: trimmed, lower case, accents removed.
export function foldText(s) {
  return stripAccents(s.trim().toLowerCase());
}

// Trimmed and lower case, accents kept, in one Unicode form (NFC), so an
// "é" typed as one character and as "e" with a combining mark are the same.
export function lowerText(s) {
  return s.trim().normalize("NFC").toLowerCase();
}

// The letters of `expected` whose accent `given` missed or changed (given
// "hopital", expected "hôpital": ["ô"]), one for each place, in order. The two
// are lined up at their ends, so a given word without the expected one's
// leading article ("hopital" for "l'hôpital") still lines up. Empty when the
// two are not the same word accents aside.
export function accentFixes(given, expected) {
  const a = lowerText(given);
  const whole = lowerText(expected);
  const b = whole.slice(Math.max(0, whole.length - a.length));
  if (a.length !== b.length || stripAccents(a) !== stripAccents(b)) return [];
  const fixes = [];
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) fixes.push(b[i]);
  }
  return fixes;
}

// A French text as a page shows it: the space before : ; ? ! », and the one after «,
// becomes a no-break space, so the sign never stands alone on a line. One character for
// one, so places in the text stay the same. Any other `lang`, and anything not a string
// (an AI reply may hold a list), is given back as it is. For display only: send, compare
// and copy the text as written.
export function frenchSpaces(text, lang) {
  if (lang !== "fr" || typeof text !== "string") return text;
  return text.replace(/ (?=[:;?!»])|(?<=«) /g, "\u00a0");
}

// Fisher-Yates on a copy. `random` is there for tests.
export function shuffle(items, random = Math.random) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// One leading French article, any case.
export function stripArticle(french) {
  return french.replace(/^(l'|le |la |les |un |une |des )/i, "");
}
