// Text helpers shared by the games and the quiz builder.

export function stripAccents(s) {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

// The games' "same word" rule: trimmed, lower case, accents removed.
export function foldText(s) {
  return stripAccents(s.trim().toLowerCase());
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
