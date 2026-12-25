/*
 * A made-up API for the signed-in app, shared by the smoke tests (through
 * page.route, support/smokeTest.js) and the Lighthouse audit (through a small
 * server, support/server.mjs). It keeps what is written to it (a note, a chat,
 * a game's result) for as long as it lives, so a page opened again finds it.
 *
 * It is strict: a call it does not know answers 501 and is kept in `unknown`,
 * which fails the test. Add the route here when a page starts to ask for more.
 * The shapes follow the backend's own answers; the learner is invented.
 */

export const LEARNER = { username: "camille", password: "a-made-up-password" };

const DAY_MS = 86_400_000;
const isoDay = (date, shift = 0) => new Date(date.getTime() + shift * DAY_MS).toISOString().slice(0, 10);

const USER = {
  id: 1,
  username: LEARNER.username,
  first_name: "Camille",
  email: "camille@example.com",
  native_language: "en",
  target_language: "fr",
  ui_language: "en",
  mode: "general",
  proficiency_level: "B1",
  target_level: "B2",
  daily_goal_minutes: 15,
  preferences: {},
  city: "Lyon",
  city_lat: 45.76,
  city_lon: 4.84,
  timezone: "UTC",
  tcf_target_nclc: null,
  tcf_exam_date: null,
  telegram_id: null,
  date_joined: "2026-01-05T14:00:00Z",
  is_staff: false,
  has_password: true,
};

const WORDS = [
  { id: 1, french: "maison", english: "house", part_of_speech: "noun", gender: "f", pronunciation: "", example: "" },
  { id: 2, french: "livre", english: "book", part_of_speech: "noun", gender: "m", pronunciation: "", example: "" },
  { id: 3, french: "jardin", english: "garden", part_of_speech: "noun", gender: "m", pronunciation: "", example: "" },
];

// "parler" in the present, by the subject the drill asks for.
const PARLER = { je: "parle", tu: "parles", "il/elle": "parle", nous: "parlons", vous: "parlez", "ils/elles": "parlent" };

const REVIEW = { due: 6, next_due_at: null, has_practised: true, open_review_id: null };

// GET /core/today/: nothing answered yet.
const todaySession = (now) => ({
  id: 42,
  date: isoDay(now),
  status: "full",
  minutes: 8,
  interests_set: true,
  article: {
    id: 9,
    topic: "culture",
    title: "Une bibliothèque ouverte toute la nuit",
    article_fr: "À Lyon, une bibliothèque de quartier reste ouverte jusqu'à deux heures du matin pendant l'hiver.",
    article_en: "In Lyon, a neighbourhood library stays open until two in the morning during the winter.",
    key_vocabulary: [{ fr: "un quartier", en: "a neighbourhood" }],
  },
  weather: null,
  items: [
    { id: "q1", kind: "true_false", prompt: "La bibliothèque ferme à midi." },
    { id: "q2", kind: "short", prompt: "Traduis : to borrow a book" },
  ],
  examples: [],
  practice: [],
  steps: [],
  answered: 0,
  total: 2,
  score: 0,
  targets: [
    {
      key: "word.emprunter",
      label_fr: "emprunter",
      label_en: "to borrow",
      kind: "word",
      grammar_slug: null,
      attempts: 0,
      strength: null,
      reason: "new_word",
    },
  ],
  returning_mistakes: 0,
  feedback: { not_useful: [], rating: null, less_topic: false },
});

// GET /core/home/: a learner in their third day.
const homeBoard = (now) => ({
  date: isoDay(now),
  path: {
    start: { date: isoDay(now, -2), level: null },
    today: isoDay(now),
    goal: { level: "B2", nclc: null, source: "target_level", date: null, date_passed: false, reached: false },
    unit: "day",
    active: [isoDay(now, -2), isoDay(now, -1), isoDay(now)],
    moments: [],
    status: [],
  },
  compass: [
    { skill: "listening", value: null, answers: 0, needed: 10 },
    { skill: "reading", value: null, answers: 4, needed: 10 },
    { skill: "writing", value: null, answers: 1, needed: 3 },
    { skill: "speaking", value: null, answers: 0, needed: 3 },
    { skill: "structures", value: 0.64, answers: 14, needed: 10 },
  ],
  days: { from: isoDay(now, -2), to: isoDay(now), first: isoDay(now, -2), counts: [6, 4, 8], current: 3, best: 3 },
  failed: [],
  daily_goal: { goal_minutes: 15, estimated_minutes: 4 },
  rhythm: { flashcards: { reviews: 12, new: 5, done: 0, finished: false }, core_review: REVIEW },
  daily_pick: {
    kind: "word",
    point_key: "word.emprunter",
    vocab_id: 142,
    headword: "emprunter",
    meaning: "to borrow",
    pronunciation: "",
    example: "J'emprunte deux livres par semaine.",
    source: "lesson",
    source_id: 12,
    reason: "new_word",
    saved_to_srs: false,
  },
  readiness: null,
  quick_ask: { suggestions: [{ kind: "explain_point", label: "emprunter" }], agents: [] },
});

const ok = (body, status = 200) => ({ status, body });
const refuse = (status, detail) => ({ status, body: { detail } });
const PUBLIC = new Set(["/users/login/", "/users/token/refresh/"]);

/** `now` is the date the made-up days are counted from. */
export function createMockApi({ now = new Date() } = {}) {
  const calls = [];
  const unknown = [];
  const notes = [];
  const chats = [];
  const gameResults = {};
  let user = { ...USER };
  let messageId = 100;

  // One session: the tokens good right now. Each refresh rotates both.
  let turn = 1;
  let session;
  const newSession = () => {
    session = { access: `made-up-access-${turn}`, refresh: `made-up-refresh-${turn}` };
    turn += 1;
    return { ...session };
  };
  newSession();

  const chatPage = (chat) => ({ ...chat, message_count: chat.messages.length, has_more: false, next_before: null });
  const noteById = (id) => notes.find((note) => String(note.id) === id);
  const saveNote = (note, body) => Object.assign(note, body, { updated_at: now.toISOString() });

  // [method, path, answer({ body, params })]; the groups of a RegExp are `params`.
  const routes = [
    ["POST", "/users/login/", ({ body }) =>
      body?.username === LEARNER.username && body?.password === LEARNER.password
        ? ok(newSession())
        : refuse(401, "No active account found with the given credentials")],
    ["POST", "/users/token/refresh/", ({ body }) =>
      body?.refresh === session.refresh ? ok(newSession()) : refuse(401, "Token is invalid or expired")],
    ["GET", "/users/me/", () => ok(user)],
    ["PATCH", "/users/me/", ({ body }) => ok((user = { ...user, ...body }))],

    ["GET", "/core/sky/", () => ok({ available: false })],
    ["GET", "/core/today/", () => ok(todaySession(now))],
    ["GET", "/core/home/", () => ok(homeBoard(now))],
    ["GET", "/core/review/", () => ok(REVIEW)],

    ["GET", "/memory/notes/", () => ok([])],
    ["GET", "/assistant/conversations/", () =>
      ok({ count: chats.length, results: chats.map(({ id, title, context, messages }) => ({ id, title, context, message_count: messages.length })) })],
    ["GET", /^\/assistant\/conversations\/(\d+)\/$/, ({ params: [id] }) => {
      const chat = chats.find((c) => String(c.id) === id);
      return chat ? ok(chatPage(chat)) : refuse(404, "Not found.");
    }],
    ["POST", "/assistant/chat/", ({ body }) => {
      let chat = chats.find((c) => c.id === body.conversation_id);
      if (!chat) {
        chat = { id: chats.length + 1, title: body.message.slice(0, 40), context: body.mode, messages: [] };
        chats.unshift(chat);
      }
      const reply = `Tu as écrit : « ${body.message} » Très bien !`;
      const mine = { id: (messageId += 1), role: "user", content: body.message, correction_status: "", corrections: [] };
      chat.messages.push(mine, { id: (messageId += 1), role: "assistant", content: reply });
      return ok({
        reply,
        blocks: [],
        provider: "mock",
        rag_used: false,
        memory_saved: null,
        conversation_id: chat.id,
        user_message_id: mine.id,
        corrections_pending: false,
      });
    }],

    ["GET", "/my-notes/", () => ok(notes.map(({ body_markdown, ...note }) => ({ ...note, body_preview: body_markdown.slice(0, 140) })))],
    ["POST", "/my-notes/", ({ body }) => {
      const note = saveNote({ id: notes.length + 1, created_at: now.toISOString() }, body);
      notes.push(note);
      return ok(note, 201);
    }],
    ["GET", /^\/my-notes\/(\d+)\/$/, ({ params: [id] }) => (noteById(id) ? ok(noteById(id)) : refuse(404, "Not found."))],
    ["PATCH", /^\/my-notes\/(\d+)\/$/, ({ params: [id], body }) =>
      noteById(id) ? ok(saveNote(noteById(id), body)) : refuse(404, "Not found.")],

    ["GET", "/agents/", () => ok([])],
    ["GET", "/content/vocabulary/random/", () => ok(WORDS)],
    ["GET", "/gamification/mini-game/results/", () => ok({ results: gameResults })],
    ["POST", "/gamification/mini-game/score/", ({ body: { game, score, total } }) => {
      gameResults[game] = { score, total, moves: null, played_at: now.toISOString() };
      return ok({ xp_earned: score * 2, total_xp: 100 + score * 2 });
    }],
    ["POST", "/progress/mistakes/", ({ body }) => ok({ saved: body.mistakes.length }, 201)],

    ["GET", "/progress/conjugation/verbs/", () => ok({ verbs: ["parler"], tenses: ["présent"] })],
    ["POST", "/progress/conjugation/check/", ({ body }) => {
      const right = PARLER[body.subject];
      return ok({ is_correct: body.answer === right, correct_answer: right, explanation: "" });
    }],
  ];

  /** One call: `path` without /api and without the query, `token` from the Authorization header. */
  function answer({ method, path, body, token }) {
    const call = `${method} ${path}`;
    calls.push(call);
    for (const [verb, pattern, reply] of routes) {
      if (verb !== method) continue;
      const found = typeof pattern === "string" ? pattern === path && [] : pattern.exec(path)?.slice(1);
      if (!found) continue;
      if (!PUBLIC.has(path) && token !== session.access) return refuse(401, "Given token not valid for any token type");
      return reply({ body, params: found });
    }
    unknown.push(call);
    return refuse(501, `No mock for ${call}: add it to e2e/support/mockApi.js`);
  }

  return {
    answer,
    unknown,
    /** The tokens of a learner who is already signed in. */
    tokens: () => ({ ...session }),
    /** How often a call ("POST /my-notes/") came. */
    count: (call) => calls.filter((c) => c === call).length,
    /** The access token has run out; the refresh token is still good. */
    expireAccess: () => {
      session.access = "made-up-access-not-given-out";
    },
    /** Both tokens have run out: only signing in helps. */
    endSession: () => {
      newSession();
    },
  };
}
