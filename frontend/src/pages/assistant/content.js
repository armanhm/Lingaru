/*
 * The Assistant's content and text helpers: the modes, the roleplay scenes,
 * the suggested starters, the tutor's persona and the @-mention agents. Moved
 * as they were from Assistant.jsx; the page (../Assistant.jsx) keeps the
 * state and the calls. Also the two class lists an agent's run shares with
 * the Assistant (PROSE, BAR_BUTTON).
 */
import { GLASS_FOCUS } from "../../components/ui";

// The tutor's markdown on glass: the typography plugin's colours follow the
// app's text tokens, so it reads at every phase.
export const PROSE =
  "prose max-w-none text-fg " +
  "[--tw-prose-body:var(--color-fg)] [--tw-prose-headings:var(--color-fg)] [--tw-prose-bold:var(--color-fg)] " +
  "[--tw-prose-bullets:var(--color-fg-2)] [--tw-prose-counters:var(--color-fg-2)] [--tw-prose-links:var(--color-accent)] " +
  "[--tw-prose-code:var(--color-fg)] [--tw-prose-quotes:var(--color-fg-2)] [--tw-prose-th-borders:var(--color-line)] " +
  "[--tw-prose-td-borders:var(--color-line)] [--tw-prose-hr:var(--color-line)] " +
  // Headings stay inside a bubble's scale: none above 18 px.
  "prose-p:my-1 prose-headings:mt-3 prose-headings:mb-1 prose-headings:font-semibold " +
  "prose-h1:text-lg prose-h2:text-lg prose-h3:text-base prose-h4:text-base " +
  "prose-ul:my-1 prose-ol:my-1 prose-li:my-0.5 prose-strong:font-semibold prose-em:italic " +
  "prose-code:rounded-sm prose-code:bg-(--sheet-fill) prose-code:px-1 prose-code:text-xs " +
  "prose-table:my-2 prose-table:border-collapse prose-table:text-[12.5px] " +
  "prose-th:border prose-th:px-2 prose-th:py-1.5 prose-th:text-left prose-th:font-semibold " +
  "prose-td:border prose-td:px-2 prose-td:py-1";

// A round glass control in a chat's page bar, straight on the sky: at least
// 44 px each way. Without its display, so a page can show it from a width on
// (add inline-flex, or hidden sm:inline-flex).
export const BAR_BUTTON =
  "glass-control min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full text-small font-semibold text-fg " +
  "transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-(--control-hover) " +
  GLASS_FOCUS;

/** Strip markdown formatting so TTS reads clean text, not "asterisk asterisk". */
export function plainText(s) {
  if (!s) return "";
  return s
    .replace(/```[\s\S]*?```/g, " ")        // fenced code blocks
    .replace(/`([^`]*)`/g, "$1")             // inline code
    .replace(/\*\*([^*]+)\*\*/g, "$1")      // bold
    .replace(/\*([^*]+)\*/g, "$1")           // italic *…*
    .replace(/_([^_]+)_/g, "$1")             // italic _…_
    .replace(/~~([^~]+)~~/g, "$1")          // strikethrough
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")     // headings
    .replace(/^\s*[-*+]\s+/gm, "")          // bullets
    .replace(/^\s*\d+\.\s+/gm, "")           // numbered lists
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1") // images
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1") // links
    .replace(/\s+/g, " ")
    .trim();
}

/* ──────────────────────────────────────────────────────────────
 * Modes & Scenarios
 * ────────────────────────────────────────────────────────────── */
export const MODE_OPTIONS = [
  {
    value: "conversation",
    labelKey: "assistant.modes.conversation.label",
    descriptionKey: "assistant.modes.conversation.description",
    taglineKey: "assistant.modes.conversation.tagline",
  },
  {
    value: "grammar_correction",
    labelKey: "assistant.modes.grammar_correction.label",
    descriptionKey: "assistant.modes.grammar_correction.description",
    taglineKey: "assistant.modes.grammar_correction.tagline",
  },
  {
    value: "grammar_explanation",
    labelKey: "assistant.modes.grammar_explanation.label",
    descriptionKey: "assistant.modes.grammar_explanation.description",
    taglineKey: "assistant.modes.grammar_explanation.tagline",
  },
  {
    value: "roleplay",
    labelKey: "assistant.modes.roleplay.label",
    descriptionKey: "assistant.modes.roleplay.description",
    taglineKey: "assistant.modes.roleplay.tagline",
  },
];

export const ROLEPLAY_SCENARIOS_FR = [
  {
    value: "roleplay_market", label: "Au marché",
    sub: "Vous êtes au marché des Enfants Rouges, à Paris. Vous voulez acheter un fromage et des fruits pour ce soir.",
    blurb: "Acheter du fromage et des fruits",
    level: "B1", minutes: 8,
    placeholder: "Bonjour ! Je voudrais un fromage pour ce soir…",
    starters: [
      "Bonjour, je cherche un fromage pour ce soir.",
      "Vous avez du Comté affiné ?",
      "C'est combien le kilo de pommes ?",
      "Je vais prendre 200 grammes, s'il vous plaît.",
    ],
  },
  {
    value: "roleplay_doctor", label: "Chez le médecin",
    sub: "Vous consultez votre médecin généraliste. Vous avez mal à la tête depuis trois jours.",
    blurb: "Décrire un symptôme",
    level: "B1", minutes: 10,
    placeholder: "Bonjour docteur. J'ai mal à la tête depuis…",
    starters: [
      "Bonjour docteur, j'ai mal à la tête depuis trois jours.",
      "Je dors mal et je suis très fatigué(e).",
      "Est-ce que je peux avoir une ordonnance ?",
      "Je suis allergique aux antibiotiques.",
    ],
  },
  {
    value: "roleplay_hotel", label: "À l'hôtel",
    sub: "Vous arrivez à votre hôtel à Lyon. Vous avez réservé une chambre pour deux nuits.",
    blurb: "Check-in et services de l'hôtel",
    level: "A2+", minutes: 6,
    placeholder: "Bonjour, j'ai une réservation au nom de…",
    starters: [
      "Bonjour, j'ai une réservation au nom de Martin.",
      "À quelle heure est le petit-déjeuner ?",
      "Est-ce que le Wi-Fi est gratuit ?",
      "Pouvez-vous m'appeler un taxi pour 8 heures ?",
    ],
  },
  {
    value: "roleplay_restaurant", label: "Au restaurant",
    sub: "Vous êtes en terrasse d'un bistrot parisien. Vous regardez la carte et vous voulez commander.",
    blurb: "Commander un plat et un dessert",
    level: "A2", minutes: 6,
    placeholder: "Bonjour, je voudrais voir la carte s'il vous plaît…",
    starters: [
      "Bonjour, je voudrais voir la carte s'il vous plaît.",
      "Quel est le plat du jour ?",
      "Je vais prendre le steak frites, à point.",
      "L'addition, s'il vous plaît !",
    ],
  },
  {
    value: "roleplay_train", label: "À la gare",
    sub: "Vous êtes à la gare de Lyon. Vous voulez acheter un billet de TGV pour Marseille.",
    blurb: "Acheter un billet de train",
    level: "A2+", minutes: 5,
    placeholder: "Bonjour, je voudrais un billet pour Marseille…",
    starters: [
      "Bonjour, un aller-retour pour Marseille s'il vous plaît.",
      "Il y a un TGV vers 9 heures ?",
      "Combien coûte le billet en seconde classe ?",
      "De quel quai part le train ?",
    ],
  },
  {
    value: "roleplay_pharmacy", label: "À la pharmacie",
    sub: "Vous entrez dans une pharmacie. Vous avez mal à la gorge et vous cherchez un médicament.",
    blurb: "Demander un médicament sans ordonnance",
    level: "A2+", minutes: 6,
    placeholder: "Bonjour, j'ai mal à la gorge depuis…",
    starters: [
      "Bonjour, j'ai mal à la gorge depuis hier.",
      "Avez-vous quelque chose contre le rhume ?",
      "Est-ce que c'est sans ordonnance ?",
      "Je peux le prendre combien de fois par jour ?",
    ],
  },
  {
    value: "roleplay_bank", label: "À la banque",
    sub: "Vous voulez ouvrir un compte bancaire pour étudiants à la BNP Paribas.",
    blurb: "Ouvrir un compte étudiant",
    level: "B1", minutes: 9,
    placeholder: "Bonjour, je voudrais ouvrir un compte étudiant…",
    starters: [
      "Bonjour, je voudrais ouvrir un compte étudiant.",
      "Quels documents dois-je apporter ?",
      "Y a-t-il des frais de tenue de compte ?",
      "Comment je peux faire un virement international ?",
    ],
  },
  {
    value: "roleplay_school", label: "À l'école",
    sub: "Vous parlez avec un professeur après un cours de français. Vous avez des questions sur le devoir.",
    blurb: "Parler à un enseignant après le cours",
    level: "B1", minutes: 8,
    placeholder: "Bonjour Madame, j'ai une question sur le devoir…",
    starters: [
      "Bonjour Madame, j'ai une question sur le devoir.",
      "Pouvez-vous m'expliquer cette règle de grammaire ?",
      "Quand est-ce que nous devons rendre la dissertation ?",
      "Est-ce que je peux avoir un peu plus de temps ?",
    ],
  },
  {
    value: "roleplay_job_interview", label: "Entretien d'embauche",
    sub: "Vous passez un entretien pour un stage de design à Paris. La recruteuse vous pose des questions.",
    blurb: "Stage / poste · entretien professionnel",
    level: "B2", minutes: 14,
    placeholder: "Bonjour, je suis candidat(e) pour le poste de…",
    starters: [
      "Bonjour, je suis candidat(e) pour le poste de stagiaire en design.",
      "Voici un peu mon parcours…",
      "Mes qualités principales sont la créativité et la rigueur.",
      "Je souhaite rejoindre votre équipe parce que…",
    ],
  },
  {
    value: "roleplay_airport", label: "À l'aéroport",
    sub: "Vous êtes au comptoir d'enregistrement à Roissy CDG. Vous partez pour Montréal.",
    blurb: "Enregistrement et bagages",
    level: "A2+", minutes: 7,
    placeholder: "Bonjour, je vais à Montréal, vol Air France…",
    starters: [
      "Bonjour, je vais à Montréal, vol Air France 348.",
      "Voici mon passeport et ma carte d'embarquement.",
      "Je n'ai qu'un bagage à main, c'est bon ?",
      "À quelle heure commence l'embarquement ?",
    ],
  },
];

export const ROLEPLAY_SCENARIOS_EN = [
  {
    value: "roleplay_deli", label: "At the deli",
    sub: "You're at a busy NYC deli at lunchtime. You want a sandwich and an iced coffee.",
    blurb: "Order a sandwich and coffee",
    level: "B1", minutes: 6,
    placeholder: "Hi, can I get a turkey sandwich…",
    starters: [
      "Hi, can I get a turkey sandwich on rye?",
      "Could I add avocado and extra mustard?",
      "And an iced coffee, with oat milk please.",
      "How much is that all together?",
    ],
  },
  {
    value: "roleplay_doctor", label: "At the doctor's",
    sub: "You've had a headache for three days. You're visiting your primary care doctor.",
    blurb: "Describe your symptoms",
    level: "B1", minutes: 10,
    placeholder: "Hi doctor, I've had a headache for…",
    starters: [
      "Hi doctor, I've had a headache for three days now.",
      "I'm not sleeping well and I feel really tired.",
      "Could you write me a prescription?",
      "I'm allergic to penicillin, by the way.",
    ],
  },
  {
    value: "roleplay_hotel", label: "Hotel check-in",
    sub: "You arrive at your hotel in San Francisco for a two-night stay.",
    blurb: "Check in and ask about amenities",
    level: "A2", minutes: 6,
    placeholder: "Hi, I have a reservation under…",
    starters: [
      "Hi, I have a reservation under the name Martinez.",
      "What time is breakfast served?",
      "Is the Wi-Fi included?",
      "Could you call me a cab for 8 AM tomorrow?",
    ],
  },
  {
    value: "roleplay_restaurant", label: "At the restaurant",
    sub: "You're at a casual restaurant in Austin. You want to order dinner and dessert.",
    blurb: "Order dinner and dessert",
    level: "A2", minutes: 6,
    placeholder: "Hi, could I see the menu please…",
    starters: [
      "Hi, could I see the menu please?",
      "What's the special tonight?",
      "I'll have the burger, medium, with fries.",
      "Could we get the check whenever you have a moment?",
    ],
  },
  {
    value: "roleplay_airport", label: "At the airport",
    sub: "You're at JFK checking in for a flight to Los Angeles.",
    blurb: "Check in and drop off your bag",
    level: "B1", minutes: 7,
    placeholder: "Hi, I'm flying to Los Angeles…",
    starters: [
      "Hi, I'm flying to Los Angeles on flight 218.",
      "Here's my passport and confirmation number.",
      "I just have one carry-on, is that okay?",
      "What time does boarding start?",
    ],
  },
];

export const PROMPT_TEMPLATES_FR = {
  conversation: [
    "Comment dit-on « I would like to make a reservation » en français ?",
    "Corrige : « Je suis allé au magasin hier et j'ai acheter du pain. »",
    "Apprends-moi 5 expressions familières utilisées par les jeunes.",
    "Quelles sont les phrases utiles pour la vie quotidienne en France ?",
    "Raconte-moi quelque chose d'intéressant sur la culture française.",
  ],
  grammar_correction: [
    "Corrige : « Je mange beaucoup de les pommes chaque matin. »",
    "Hier, j'ai été au cinéma, est-ce correct ?",
    "Vérifie l'accord : « La voiture est beau et rapide. »",
    "Est-ce correct : « Il faut que tu viens avec moi » ?",
  ],
  grammar_explanation: [
    "Quelle est la différence entre passé composé et imparfait ?",
    "Quand utilise-t-on le subjonctif en français ?",
    "Explique du, de la, des, et de, avec des exemples.",
    "Comment marchent les verbes pronominaux ?",
    "Quand utilise-t-on « y » et « en » ?",
  ],
  // Roleplay starters are scenario-specific, see ROLEPLAY_SCENARIOS[*].starters
};

export const PROMPT_TEMPLATES_EN = {
  conversation: [
    "How do you say 'I would like to make a reservation' in English?",
    "Correct this: 'I goed to the store yesterday and buyed some bread.'",
    "Teach me 5 idioms native speakers use every day.",
    "What are useful phrases for everyday life in the US?",
    "Tell me something interesting about American culture.",
  ],
  grammar_correction: [
    "Correct this: 'She don't likes coffee in the morning.'",
    "Is this right: 'Yesterday I have gone to the cinema'?",
    "Check the agreement: 'The cars is fast and shiny.'",
    "Is this correct: 'If I would have known, I would have come'?",
  ],
  grammar_explanation: [
    "What's the difference between simple past and present perfect?",
    "When do you use 'will' vs 'going to'?",
    "Explain a/an/the with concrete examples.",
    "How do phrasal verbs work?",
    "When do you use 'who' vs 'whom'?",
  ],
};

export const TUTOR = {
  name: "Claire",
  region: "Paris",
  style: "amicale",
  desc: "Trentenaire parisienne. Tutoie, parle vite, taquine gentiment.",
};

/* ──────────────────────────────────────────────────────────────
 * @-mention agents
 * Type "@" in the composer to summon a specific behaviour for the
 * current message. Each agent can override the assistant mode for
 * that single turn and prepends a directive to the message body.
 * ────────────────────────────────────────────────────────────── */
// Per-agent block-fence hints. Each string ends with a literal example of
// the JSON we want emitted. The schema is the contract enforced by
// apps.assistant.blocks (audio, vocab_card, expression, conjugation_table,
// quiz). Putting the example INSIDE the directive, instead of relying on
// the agent's bottom-of-prompt instruction, gets gemini-2.0-flash to
// actually emit the fence; without it the model just returns prose.
const BLOCKS_FOOTER =
  "\n\nIMPORTANT: après ta réponse en prose, ajoute UN bloc fenced ```blocks au format JSON " +
  "strict (double-quoted, pas de virgule finale). Schéma autorisé : " +
  "{type:'audio', text, lang} · {type:'vocab_card', french, english, pos?, example_fr?} · " +
  "{type:'expression', fr, en, note?} · {type:'conjugation_table', verb, tense, rows:[{pronoun, form}]} · " +
  "{type:'quiz', questions:[{kind, prompt, ...}]} avec kind ∈ mcq/multi/true_false/matching/short.";

const CONJUGATE_EXAMPLE =
  BLOCKS_FOOTER +
  "\n\nExemple pour 'aller, présent' :\n```blocks\n" +
  '[{"type":"conjugation_table","verb":"aller","tense":"présent",' +
  '"rows":[{"pronoun":"je","form":"vais"},{"pronoun":"tu","form":"vas"},' +
  '{"pronoun":"il/elle","form":"va"},{"pronoun":"nous","form":"allons"},' +
  '{"pronoun":"vous","form":"allez"},{"pronoun":"ils/elles","form":"vont"}]}]\n' +
  "```\nÉmets une `conjugation_table` PAR temps demandé (donc plusieurs blocs).";

const VOCAB_EXAMPLE =
  BLOCKS_FOOTER +
  "\n\nExemple pour 'marché' :\n```blocks\n" +
  '[{"type":"vocab_card","french":"marché","english":"market","pos":"n.m.",' +
  '"example_fr":"Je vais au marché tous les samedis."},' +
  '{"type":"audio","text":"marché","lang":"fr"}]\n```';

const IDIOM_EXAMPLE =
  BLOCKS_FOOTER +
  "\n\nExemple :\n```blocks\n" +
  '[{"type":"expression","fr":"avoir le cafard","en":"to feel down",' +
  '"note":"Littéralement : avoir le cafard. Registre : familier."}]\n```';

const PRON_EXAMPLE =
  BLOCKS_FOOTER +
  "\n\nExemple :\n```blocks\n" +
  '[{"type":"audio","text":"<le mot ou la phrase>","lang":"fr"}]\n```';

export const AGENTS = [
  { key: "grammar",   label: "Grammar",      hint: "Explique un point de grammaire", mode: "grammar_explanation",
    directive: "Explique le point de grammaire suivant en français, avec des exemples concrets B1-B2." + BLOCKS_FOOTER },
  { key: "correct",   label: "Correct",      hint: "Corrige un texte français",       mode: "grammar_correction",
    directive: "Corrige ce texte en français et explique chaque erreur." },
  { key: "vocab",     label: "Vocab",        hint: "Définition d'un mot",              mode: "conversation",
    directive: "Donne la définition, le genre, la prononciation IPA et 2 exemples du mot suivant." + VOCAB_EXAMPLE },
  { key: "conjugate", label: "Conjugate",    hint: "Conjugue un verbe",                 mode: "conversation",
    directive: "Conjugue le verbe suivant aux 8 temps principaux (présent, imparfait, passé composé, futur simple, conditionnel présent, subjonctif présent, impératif, plus-que-parfait)." + CONJUGATE_EXAMPLE },
  { key: "translate", label: "Translate",    hint: "Traduit FR ↔ EN",                  mode: "conversation",
    directive: "Traduis ce texte. Détecte la langue source et donne la traduction dans l'autre langue, avec une note sur les choix difficiles." + BLOCKS_FOOTER },
  { key: "idiom",     label: "Idiom",        hint: "Explique une expression française", mode: "conversation",
    directive: "Explique cette expression idiomatique française : sens littéral, sens réel, registre, et un exemple d'usage." + IDIOM_EXAMPLE },
  { key: "culture",   label: "Culture",      hint: "Note culturelle sur la France",    mode: "conversation",
    directive: "Donne une note culturelle française liée au sujet suivant : contexte, anecdote, mots-clés." + BLOCKS_FOOTER },
  { key: "pron",      label: "Pronunciation", hint: "Prononciation + IPA",              mode: "conversation",
    directive: "Donne la prononciation phonétique (IPA) et un conseil concret pour bien prononcer ce mot/phrase." + PRON_EXAMPLE },
  { key: "exam",      label: "Exam",         hint: "Coach TCF / TEF",                  mode: "conversation",
    directive: "Tu es un coach TCF / TEF. Réponds avec : (1) format ou stratégie selon la demande, (2) un exemple concret tiré de l'examen, (3) une mini-action à faire dans les 10 prochaines minutes. Ton ferme et bienveillant. Sujet :" + BLOCKS_FOOTER },
];
export const AGENTS_BY_KEY = Object.fromEntries(AGENTS.map((a) => [a.key, a]));

/** Returns { start, end, query } if the caret sits inside an @-mention being typed, else null. */
export function findActiveMention(text, caret) {
  if (caret == null) return null;
  let i = caret - 1;
  while (i >= 0) {
    const ch = text[i];
    if (ch === "@") {
      if (i === 0 || /\s/.test(text[i - 1])) {
        const slice = text.slice(i + 1, caret);
        if (!/\s/.test(slice)) {
          return { start: i, end: caret, query: slice };
        }
      }
      return null;
    }
    if (/\s/.test(ch)) return null;
    i--;
  }
  return null;
}

/** Returns the array of complete @agent tokens currently in the text (only valid ones). */
export function parseMentions(text) {
  const out = [];
  const re = /(^|\s)@([a-zA-Z]+)(?![\p{L}\p{N}_])/gu;
  let match;
  while ((match = re.exec(text)) !== null) {
    const key = match[2].toLowerCase();
    if (AGENTS_BY_KEY[key]) out.push({ key, index: match.index + match[1].length });
  }
  return out;
}

/** Strip @agent tokens from text, used when sending to keep the conversation clean. */
export function stripMentions(text) {
  return text.replace(/(^|\s)@([a-zA-Z]+)(?![\p{L}\p{N}_])/gu, (full, lead, name) => {
    return AGENTS_BY_KEY[name.toLowerCase()] ? lead : full;
  }).trim();
}

/* ──────────────────────────────────────────────────────────────
 * Corrections
 * ────────────────────────────────────────────────────────────── */

/** The API's corrections ({ id, original, corrected, reason }) as the issues the bubble draws. */
export function toIssues(corrections) {
  return (corrections || []).map((c) => ({ id: c.id, from: c.original, to: c.corrected, note: c.reason }));
}

/** A message with `issues` from its stored corrections, when it has some; any other message as it is. */
export function withIssues(message) {
  if (!Array.isArray(message.corrections) || message.corrections.length === 0) return message;
  return { ...message, issues: toIssues(message.corrections) };
}
