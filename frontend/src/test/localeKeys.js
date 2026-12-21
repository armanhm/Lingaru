// Every leaf key of a locale object as a dotted path, in order, so a test can
// say two locales "have the same keys":
//   expect(keyPaths(fr.miniGames.wordScramble)).toEqual(keyPaths(en.miniGames.wordScramble));
export function keyPaths(o, prefix = "") {
  return Object.entries(o).flatMap(([k, v]) =>
    v && typeof v === "object" ? keyPaths(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );
}
