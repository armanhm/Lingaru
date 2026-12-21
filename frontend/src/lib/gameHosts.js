// Who hosts each mini-game on the games hub: for now one of the app's agents
// (backend/apps/agents, by slug), until the characters project gives the
// games characters of their own. Swap a host here and nowhere else.
//
// The pairing (one agent per game, none twice):
//   Word scramble    Idiom Hunter         finds the word hidden in the letters
//   Match pairs      Vocab Explorer       French and English words side by side
//   Gender snap      Grammar Coach        le or la is grammar
//   Speed round      Translation Lab      is this the right translation?
//   Missing letter   Writing Editor       spelling, letter by letter
//   Listening        Pronunciation Buddy  hearing a word and writing it down
export const GAME_HOSTS = {
  wordScramble: "idiom-hunter",
  matchPairs: "vocab-explorer",
  genderSnap: "grammar-coach",
  speedRound: "translation-lab",
  missingLetter: "writing-editor",
  listening: "pronunciation-buddy",
};

// Each agent's colour, one of the Sky ramps (accent, ok, warn), so the hub's
// row of hosts mixes the three. The agents' own `tint` names a gradient of
// the old palette, which Sky folds into far fewer colours (most of them
// into accent), so the hub keeps its own choice here. An agent missing from
// this list takes accent.
export const HOST_TONES = {
  "grammar-coach": "accent",
  "writing-editor": "warn",
  "verb-studio": "accent",
  "vocab-explorer": "ok",
  "translation-lab": "accent",
  "idiom-hunter": "warn",
  "culture-guide": "ok",
  "pronunciation-buddy": "ok",
  "exam-coach": "accent",
};

export const TONES = ["accent", "ok", "warn"];

// Up to two capital letters from the agent's name: "Grammar Coach" is "GC",
// "Plume" is "P". Letters only, so "Idiom-Hunter" is "IH" too.
export function monogram(name) {
  const words = String(name ?? "")
    .split(/[^\p{L}]+/u)
    .filter(Boolean);
  return words
    .slice(0, 2)
    .map((w) => w[0].toLocaleUpperCase())
    .join("");
}

// The host of game `id` among `agents` (the /agents/ list): { slug, name,
// tone, monogram }. `undefined` while the agents are not known yet, `null`
// when the game has no host or its agent is not in the list (inactive, or
// not seeded): the hub then draws a neutral mark.
export function hostFor(id, agents) {
  if (agents === undefined) return undefined;
  const slug = GAME_HOSTS[id];
  const agent = slug && Array.isArray(agents) ? agents.find((a) => a.slug === slug) : null;
  if (!agent || !agent.name) return null;
  return {
    slug,
    name: agent.name,
    tone: HOST_TONES[slug] ?? "accent",
    monogram: monogram(agent.name),
  };
}
