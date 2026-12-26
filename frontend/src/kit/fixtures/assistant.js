// The Assistant's made-up chats: Camille's in French, Léa's in English. The
// replies carry markdown, as the real ones do. Each learner's first message
// comes back checked, with one correction, as the API sends it (the page
// draws it under the bubble, with "Not a mistake").

const CHATS = {
  fr: [
    { id: 31, title: "Mes projets du week-end", message_count: 4, context: "conversation" },
    { id: 30, title: "Commander dans un café", message_count: 6, context: "roleplay_restaurant" },
    { id: 29, title: "Le subjonctif, encore", message_count: 8, context: "grammar_explanation" },
  ],
  en: [
    { id: 41, title: "Weekend plans", message_count: 4, context: "conversation" },
    { id: 40, title: "Ordering at a deli", message_count: 6, context: "roleplay_deli" },
  ],
};

const MESSAGES = {
  fr: [
    {
      id: 311,
      role: "user",
      content: "Ce week-end, je vais aller au marché et je achète des fruits.",
      correction_status: "done",
      corrections: [
        { id: "k1", original: "je achète", corrected: "j'achète", reason: "Devant une voyelle, je devient j'." },
      ],
    },
    {
      role: "assistant",
      content:
        "Super plan ! Une petite correction : on écrit **j'achète**, pas *je achète* : devant une voyelle, *je* devient *j'*.\n\n" +
        "Et qu'est-ce que tu vas acheter au marché ?",
    },
    { role: "user", content: "Des pommes et des fraises, si elles sont belles." },
    {
      role: "assistant",
      content: "Parfait, pas de faute. « Si elles sont belles » est très naturel. Tu y vas avec qui ?",
    },
  ],
  en: [
    {
      id: 411,
      role: "user",
      content: "This weekend I go to the market and buy some fruits.",
      correction_status: "done",
      corrections: [
        { id: "k2", original: "I go", corrected: "I'm going", reason: "For a plan, use going to or the present continuous." },
      ],
    },
    {
      role: "assistant",
      content:
        "Nice plan! For a plan, say **I'm going to the market**, and *fruit* stays singular here.\n\n" +
        "What are you going to buy?",
    },
    { role: "user", content: "Apples and strawberries, if they look good." },
    { role: "assistant", content: "Perfect, no mistakes. Who are you going with?" },
  ],
};

// The memory notes as the API sends them (Settings lists them by category,
// with their source and age).
const daysAgo = (days) => new Date(Date.now() - days * 86400000).toISOString();
const note = (id, content, category, source, days) => ({
  id,
  content,
  category,
  source,
  is_active: true,
  updated_at: daysAgo(days),
});
const NOTES = {
  fr: () => [
    note(1, "Camille habite à Toronto et apprend le français pour le travail.", "background", "assistant", 3),
    note(2, "Préfère des exemples tirés de la cuisine.", "preference", "user", 1),
  ],
  en: () => [note(3, "Léa likes examples from cooking.", "preference", "user", 1)],
};

// The level each chat was given in this frame, "" when it is automatic.
const levels = {};

export const assistantRoutes = [
  { method: "get", path: "/assistant/level/", reply: () => ({ automatic: "B1" }) },
  { method: "get", path: "/assistant/conversations/", reply: ({ learner }) => ({ count: CHATS[learner].length, results: CHATS[learner] }) },
  {
    method: "get",
    path: /^\/assistant\/conversations\/\d+\/$/,
    reply: ({ learner }) => ({ ...CHATS[learner][0], level: levels[learner] ?? "", messages: MESSAGES[learner] }),
  },
  {
    method: "post",
    path: "/assistant/chat/",
    reply: ({ learner, body }) => ({
      reply: learner === "en" ? "Got it. Tell me more!" : "D'accord. Raconte-moi la suite !",
      level: (levels[learner] = body?.level ?? levels[learner] ?? ""),
      conversation_id: CHATS[learner][0].id,
      provider: "kit",
      blocks: [],
    }),
  },
  {
    method: "get",
    path: /^\/assistant\/messages\/\d+\/corrections\/$/,
    reply: ({ learner }) => ({ status: "done", corrections: MESSAGES[learner][0].corrections }),
  },
  // "Not a mistake": the one correction goes, none is left.
  { method: "delete", path: /^\/assistant\/messages\/\d+\/corrections\/[^/]+\/$/, reply: () => ({ corrections: [] }) },
  { method: "get", path: "/memory/notes/", reply: ({ learner }) => NOTES[learner]() },
];
