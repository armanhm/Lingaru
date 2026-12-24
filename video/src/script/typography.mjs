const NO_BREAK = "\u00a0";
// Articles, subject pronouns, "et", "ou", "a" and "est": they stay with the word they belong to.
const SMALL_WORD = /(?<=^|[\s«(])(le|la|les|un|une|des|du|au|aux|je|tu|il|elle|on|et|ou|a|est|à) /gi;

// French typesetting for the screen: signs and small words stay with their neighbour,
// apostrophes are curled. The script keeps plain spaces and apostrophes, which is what
// the voice reads.
export const typeset = (text) =>
  text
    .replace(/« /g, `«${NO_BREAK}`)
    .replace(/ (?=[»?!:;])/g, NO_BREAK)
    .replace(SMALL_WORD, `$1${NO_BREAK}`)
    .replace(/'/g, "\u2019");
