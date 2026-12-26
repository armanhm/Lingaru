/*
 * A made-up API for the signed-in app, shared by the smoke tests (through
 * page.route, support/smokeTest.js) and the Lighthouse audit (through a small
 * server, support/server.mjs). It keeps what is written to it (a note, a chat,
 * a game's result) for as long as it lives, so a page opened again finds it.
 *
 * It is strict: a call it does not know answers 501 and is kept in `unknown`,
 * which fails the test. Add the route here when a page starts to ask for more.
 * It refuses what the backend refuses. backend/tests/test_smoke_mock.py sends the
 * same calls to both and compares the statuses and the fields: add the new route
 * there too. The learner is invented.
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
  correct_chat_messages: true,
  telegram_id: null,
  date_joined: "2026-01-05T14:00:00Z",
  is_staff: false,
  has_password: true,
};

const word = (id, french, english, gender) => ({
  id,
  french,
  english,
  pronunciation: "",
  example_sentence: "",
  gender,
  part_of_speech: "noun",
  audio_url: null,
});
const WORDS = [word(1, "maison", "house", "f"), word(2, "livre", "book", "m"), word(3, "jardin", "garden", "m")];

const GAMES = ["word_scramble", "match_pairs", "gender_snap", "speed_round", "missing_letter", "listening_challenge"];

// The one verb and tense the drill has, by subject.
const PARLER = { je: "parle", tu: "parles", "il/elle": "parle", nous: "parlons", vous: "parlez", "ils/elles": "parlent" };

const CHAT_MODE = /^(conversation|grammar_correction|grammar_explanation|roleplay_\w+)$/;
const LEVELS = ["", "A1", "A2", "B1", "B2", "C1", "C2"];
// The one mistake the made-up check finds.
const MISTAKE = { original: "Je achète", corrected: "J'achète", reason: "Je devient j' devant une voyelle." };

// What the learner has before the first game, and the badge its points earn.
const XP = 998;
const XP_COLLECTOR = {
  id: 5,
  name: "XP Collector",
  description: "Earn 1000 XP",
  icon: "zap",
  criteria_type: "total_xp",
  criteria_value: 1000,
};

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
    is_magazine: false,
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

const ok = (body, status = 200, headers = {}) => ({ status, body, headers });
const refuse = (status, detail) => ({ status, body: { detail } });
const invalid = (field, message) => ({ status: 400, body: { [field]: [message] } });
const blank = (value) => typeof value !== "string" || !value.trim();
const pick = (from, keys) => Object.fromEntries(keys.map((key) => [key, from[key]]));

const NOTE_LIST = ["id", "title", "kind", "tags", "language", "is_favorite", "is_public", "updated_at"];
const CHAT = ["id", "title", "context", "created_at"];
const PUBLIC = new Set(["/users/login/", "/users/token/refresh/"]);

/** `now` is the date the made-up days are counted from. */
export function createMockApi({ now = new Date() } = {}) {
  const calls = [];
  const unknown = [];
  const notes = [];
  const chats = [];
  const gameResults = {};
  const badges = [];
  let xp = XP;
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

  const at = now.toISOString();
  const addMessage = (chat, role, content, more) => {
    const message = {
      id: (messageId += 1),
      role,
      content,
      blocks: [],
      provider: "",
      tokens_used: 0,
      corrections: [],
      correction_status: "",
      created_at: at,
      ...more,
    };
    chat.messages.push(message);
    return message;
  };
  const noteById = (id) => notes.find((note) => String(note.id) === id);
  // A title is needed and never blank; a PATCH may leave it out.
  const saveNote = (note, body, status) => {
    if (body.title === undefined && status === 201) return invalid("title", "This field is required.");
    if (body.title !== undefined && blank(body.title)) return invalid("title", "This field may not be blank.");
    Object.assign(note, body, { title: (body.title ?? note.title).trim(), updated_at: at });
    if (status === 201) notes.push(note);
    return ok(note, status);
  };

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
    ["GET", "/assistant/level/", () => ok({ automatic: "B1" })],
    ["GET", "/assistant/conversations/", () =>
      ok({
        count: chats.length,
        next: null,
        previous: null,
        results: chats.map((chat) => ({ ...pick(chat, CHAT), message_count: chat.messages.length })),
      })],
    ["GET", /^\/assistant\/conversations\/(\d+)\/$/, ({ params: [id] }) => {
      const chat = chats.find((c) => String(c.id) === id);
      return chat ? ok({ ...chat, has_more: false, next_before: null }) : refuse(404, "Not found.");
    }],
    ["POST", "/assistant/chat/", ({ body }) => {
      if (blank(body.message)) return invalid("message", "This field may not be blank.");
      if (!CHAT_MODE.test(body.mode ?? "conversation")) return invalid("mode", `"${body.mode}" is not a valid choice.`);
      if (!LEVELS.includes(body.level ?? "")) return invalid("level", `"${body.level}" is not a valid choice.`);
      let chat = chats.find((c) => c.id === body.conversation_id);
      if (!chat && body.conversation_id) return refuse(404, "Conversation not found.");
      if (!chat) {
        chat = { id: chats.length + 1, title: body.message.slice(0, 50), context: null, level: "", created_at: at, messages: [] };
        chats.unshift(chat);
      }
      // The learner's choice for this chat, kept with it; "" is back to the automatic one.
      chat.level = body.level ?? chat.level;
      // Three words or more are checked in the background.
      const checked = body.check_mistakes !== false && body.message.trim().split(/\s+/).length >= 3;
      const mine = addMessage(chat, "user", body.message, { correction_status: checked ? "pending" : "" });
      const reply = addMessage(chat, "assistant", `Tu as écrit : « ${body.message} » Très bien !`, { provider: "mock", tokens_used: 25 });
      return ok({
        reply: reply.content,
        blocks: reply.blocks,
        conversation_id: chat.id,
        provider: reply.provider,
        tokens_used: reply.tokens_used,
        rag_used: false,
        user_message_id: mine.id,
        corrections_pending: checked,
        level: chat.level,
      });
    }],
    // The check is done by the time the page asks.
    ["GET", /^\/assistant\/messages\/(\d+)\/corrections\/$/, ({ params: [id] }) => {
      const mine = chats.flatMap((chat) => chat.messages).find((m) => m.role === "user" && String(m.id) === id);
      if (!mine) return refuse(404, "Not found.");
      if (mine.correction_status === "pending") {
        mine.correction_status = "done";
        if (mine.content.includes(MISTAKE.original)) mine.corrections = [{ id: `c${id}`, ...MISTAKE }];
      }
      return ok({ status: mine.correction_status, corrections: mine.corrections });
    }],

    ["GET", "/my-notes/", () =>
      ok(notes.map((note) => ({ ...pick(note, NOTE_LIST), body_preview: note.body_markdown.slice(0, 140) })))],
    ["POST", "/my-notes/", ({ body }) => {
      const empty = { kind: "freeform", body_markdown: "", tags: [], language: "fr", is_favorite: false, is_public: false };
      return saveNote({ id: notes.length + 1, title: "", ...empty, created_at: at }, body, 201);
    }],
    ["GET", /^\/my-notes\/(\d+)\/$/, ({ params: [id] }) => (noteById(id) ? ok(noteById(id)) : refuse(404, "Not found."))],
    ["PATCH", /^\/my-notes\/(\d+)\/$/, ({ params: [id], body }) =>
      noteById(id) ? saveNote(noteById(id), body, 200) : refuse(404, "Not found.")],

    ["GET", "/agents/", () => ok([])],
    ["GET", "/content/vocabulary/random/", () => ok(WORDS)],
    ["GET", "/gamification/mini-game/results/", () => ok({ results: gameResults })],
    ["POST", "/gamification/mini-game/score/", ({ body: { game, score, total, moves = null } }) => {
      if (!GAMES.includes(game)) return refuse(400, "Invalid game.");
      if (!Number.isInteger(score) || !Number.isInteger(total) || score < 0 || total < 1) return refuse(400, "Invalid score.");
      gameResults[game] = { score: Math.min(score, total), total, moves, played_at: at };
      if (score <= 0) return ok({ xp_earned: 0 });
      xp += score * 2;
      const earned = xp >= XP_COLLECTOR.criteria_value && badges.length === 0;
      if (earned) badges.push({ ...XP_COLLECTOR, earned_at: at, announced: false });
      return ok({ xp_earned: score * 2, total_xp: xp }, 200, earned ? { "X-New-Badges": "1" } : {});
    }],
    ["GET", "/gamification/badges/new/", () =>
      ok({ badges: badges.filter((badge) => !badge.announced).map(({ announced: _, ...badge }) => badge) })],
    ["POST", "/gamification/badges/announced/", ({ body }) => {
      if (!Array.isArray(body.ids) || !body.ids.length) return invalid("ids", "This list may not be empty.");
      const shown = badges.filter((badge) => !badge.announced && body.ids.includes(badge.id));
      for (const badge of shown) badge.announced = true;
      return ok({ announced: shown.length });
    }],
    ["POST", "/progress/mistakes/", ({ body }) => {
      if (!GAMES.includes(body.source)) return invalid("source", `"${body.source}" is not a valid choice.`);
      if (!body.mistakes?.length) return invalid("mistakes", "This field is required.");
      return ok({ saved: body.mistakes.length }, 201);
    }],

    ["GET", "/progress/conjugation/verbs/", () => ok({
      verbs: ["parler"],
      tenses: ["present"],
      conjugations: { parler: { present: Object.keys(PARLER) } },
      labels: {},
      tense_labels: { present: "présent" },
    })],
    ["POST", "/progress/conjugation/check/", ({ body: { verb, tense, subject, answer: given } }) => {
      if ([verb, tense, subject, given].some(blank)) {
        return refuse(400, "verb, tense, subject, and answer are all required.");
      }
      const right = verb === "parler" && tense === "present" && PARLER[subject];
      if (!right) return refuse(404, "No conjugation data found for this combination.");
      return ok({ is_correct: given.trim() === right, correct_answer: right, explanation: "" });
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
