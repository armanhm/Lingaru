// A made-up Grammar Coach that remembers: the plan, a session, its rounds and
// their answers, as the server keeps them (apps/agents/coach). The UI kit's
// frames and the page's tests both talk to it. The sentences are made up.

const TOPICS = {
  "passe-compose-etre": { id: 2, slug: "passe-compose-etre", title: "Le passé composé avec être", cefr_level: "A2" },
  imparfait: { id: 3, slug: "imparfait", title: "L'imparfait", cefr_level: "A2" },
  "plus-que-parfait": { id: 4, slug: "plus-que-parfait", title: "Le plus-que-parfait", cefr_level: "B1" },
  "pronoms-y-en": { id: 5, slug: "pronoms-y-en", title: "Les pronoms y et en", cefr_level: "B1" },
};

const QUESTIONS = [
  { id: 11, type: "mcq", prompt: "Elle ___ partie hier.", options: ["a", "est", "ont", "sera"], answer: "est", why: "Partir se conjugue avec être au passé composé." },
  { id: 12, type: "fill_blank", prompt: "Marie ___ (aller) au cinéma hier.", options: [], answer: "est allée", why: "Aller prend être, et le participe s'accorde avec le sujet : Marie est au féminin." },
  { id: 13, type: "mcq", prompt: "Ils ___ nés à Lyon.", options: ["ont", "sont"], answer: "sont", why: "Naître se conjugue avec être." },
  { id: 14, type: "error_detect", prompt: "Nous avons arrivés à midi.", options: [], answer: "avons", why: "Arriver prend être : nous sommes arrivés." },
  { id: 15, type: "mcq", prompt: "Tu es ___ avec ta sœur, Paul ?", options: ["venu", "venue", "venus"], answer: "venu", why: "Le participe s'accorde avec le sujet : Paul, au masculin." },
  { id: 16, type: "mcq", prompt: "Quand j'étais petit, je ___ au foot.", options: ["jouais", "ai joué"], answer: "jouais", why: "Une habitude dans le passé demande l'imparfait." },
  { id: 17, type: "mcq", prompt: "Il ___ déjà mangé quand je suis arrivé.", options: ["avait", "a"], answer: "avait", why: "L'action est finie avant une autre action passée." },
  { id: 18, type: "mcq", prompt: "Tu vas à Paris ? Oui, j'___ vais demain.", options: ["y", "en"], answer: "y", why: "Y remplace un lieu." },
];

const EXPLANATION =
  "Tu as écrit « elle a parti ». **Partir** prend l'auxiliaire **être**, donc on dit : « elle **est partie** ».\n\n" +
  "Au passé composé, les verbes qui disent un déplacement ou un changement d'état, comme aller, venir, arriver, partir, " +
  "naître ou devenir, se conjuguent avec être. Le participe s'accorde alors avec le sujet, comme un adjectif :\n\n" +
  "- Il est parti tôt.\n- Elles sont arrivées à midi.\n\n" +
  "Pour l'accord, demande-toi toujours qui fait l'action.";
// Our own text, when the AI plans are used up.
const OWN_EXPLANATION =
  "Quelques verbes forment le passé composé avec être.\n\n**Formule :** être au présent + participe passé\n\n" +
  "**Exemples :**\n\n- Je suis allé au marché. (I went to the market.)\n- Elle est née en mai. (She was born in May.)";
const REASON = "Tu as pris l'auxiliaire **avoir**. Ici, le verbe dit un changement : il prend **être**.";
const REASONS = {
  12: "Tu as écrit « a allé », avec l'auxiliaire **avoir**. Aller est un déplacement : il prend **être**, et « allée » suit Marie.",
  15: "Tu as accordé avec ta sœur, mais c'est **Paul** qui est venu : le participe suit le sujet.",
};
const REPLY =
  "Regarde le sujet : **Marie** est au féminin. Avec être, le participe s'accorde avec elle, comme un adjectif. Et souviens-toi de l'auxiliaire que demandent les verbes de déplacement.";

const refuse = (status, data = {}) =>
  Object.assign(new Error(`made-up ${status}`), { response: { status, data } });
const choice = (slug, why, times = 0) => {
  const { title, cefr_level } = TOPICS[slug];
  return { slug, title, cefr_level, why, times };
};
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

/*
 * `check`: a learner about whom nothing is known yet. `usedUp`: the AI plans are used up: our
 * own explanation, no reasons, and typed questions get no answer.
 * `answer(method, path, body)` gives the data, or throws an error with `response`.
 */
export function coachServer({ check = false, usedUp = false } = {}) {
  let ids = 100;
  const sessions = new Map();
  const id = () => (ids += 1);
  const say = (session, role, content, blocks = []) =>
    session.messages.push({ id: id(), role, content, blocks, corrections: [], correction_status: "" });
  const lastRound = (session) => session.rounds.at(-1) ?? null;
  const isOpen = (round) => Boolean(round) && !round.completed;

  function addRound(session, questions) {
    const round = { session_id: id(), questions, given: {}, reasons: {}, completed: false };
    session.rounds.push(round);
    const title = session.topic?.title ?? "Mes points faibles";
    say(session, "assistant", "", [{ type: "grammar_round", session_id: round.session_id, title, total: questions.length }]);
  }

  function roundBody(round) {
    const items = round.questions.map(({ id: item, type, prompt, options, answer, why }) => ({
      id: item, type, prompt, options, difficulty: 1,
      answer: item in round.given
        ? { user_answer: round.given[item], correct: same(round.given[item], answer), correct_answer: answer, explanation: why }
        : null,
    }));
    const score = items.filter((i) => i.answer?.correct).length;
    const at = items.findIndex((i) => !i.answer);
    return {
      session_id: round.session_id, completed: round.completed, items, score, reasons: round.reasons,
      position: round.completed || at < 0 ? null : at,
      result: round.completed ? { id: round.session_id, score, total: items.length } : null,
    };
  }

  function next(session) {
    const missed = session.topic ? null : roundBody(lastRound(session)).items.find((i) => i.answer && !i.answer.correct);
    const all = [
      choice("passe-compose-etre", missed ? "missed" : "new", missed ? 1 : 0),
      choice("imparfait", "due"), choice("plus-que-parfait", "new"), choice("pronoms-y-en", "weakest"),
    ].filter((c) => c.slug !== session.topic?.slug);
    return { point: all[0], others: all.slice(1, 4) };
  }

  function body(session) {
    const round = lastRound(session);
    return {
      conversation_id: session.id, topic: session.topic, messages: session.messages,
      round: round && roundBody(round), next: isOpen(round) ? null : next(session),
    };
  }

  function open() {
    const session = [...sessions.values()].reverse().find((s) => !lastRound(s) || isOpen(lastRound(s)));
    return session ? { conversation_id: session.id, topic: session.topic } : null;
  }

  const plan = () => ({
    check,
    point: check ? null : choice("passe-compose-etre", "missed", 3),
    others: [choice("imparfait", "due"), choice("plus-que-parfait", "new"), choice("pronoms-y-en", "weakest")],
    open: open(),
  });

  function explain(session, slug) {
    session.topic = TOPICS[slug];
    say(session, "assistant", usedUp ? OWN_EXPLANATION : EXPLANATION);
  }

  function start({ topic }) {
    const waiting = [...sessions.values()].find((s) => (s.topic?.slug ?? null) === topic && (!lastRound(s) || isOpen(lastRound(s))));
    if (waiting) return body(waiting);
    const session = { id: id(), topic: null, messages: [], rounds: [] };
    sessions.set(session.id, session);
    if (topic) explain(session, topic);
    else addRound(session, QUESTIONS);
    return body(session);
  }

  function chat({ message, conversation_id: at }) {
    if (usedUp) throw refuse(503);
    const session = sessions.get(at);
    const said = session ?? { messages: [] };
    say(said, "user", message);
    say(said, "assistant", REPLY);
    return { reply: REPLY, blocks: [], conversation_id: at ?? id(), provider: "made-up" };
  }

  const theirs = (at) => {
    const session = sessions.get(Number(at));
    if (!session) throw refuse(404);
    return session;
  };
  const roundOf = (at) => {
    for (const session of sessions.values()) {
      const round = [...session.rounds, ...(session.earlier ?? [])].find((r) => r.session_id === Number(at));
      if (round) return round;
    }
    throw refuse(404, { code: "session_not_found" });
  };

  const ROUTES = [
    ["get", /^\/agents\/coach\/$/, plan],
    ["post", /^\/agents\/coach\/$/, (_, given) => start(given)],
    ["get", /^\/agents\/coach\/(\d+)\/$/, ([at]) => body(theirs(at))],
    ["post", /^\/agents\/coach\/(\d+)\/round\/$/, ([at]) => {
      const session = theirs(at);
      if (!isOpen(lastRound(session))) addRound(session, QUESTIONS.slice(0, 5));
      return body(session);
    }],
    ["post", /^\/agents\/coach\/(\d+)\/topic\/$/, ([at], { topic }) => {
      const session = theirs(at);
      explain(session, topic);
      const earlier = session.rounds;
      session.rounds = [];
      session.earlier = [...(session.earlier ?? []), ...earlier];
      return body(session);
    }],
    ["post", /^\/agents\/coach\/(\d+)\/reason\/$/, ([at], { item_id: item }) => {
      const reason = usedUp ? null : (REASONS[item] ?? REASON);
      lastRound(theirs(at)).reasons[item] = reason;
      return { reason };
    }],
    ["get", /^\/agents\/grammar-coach\/runs\/$/, () =>
      [...sessions.values()].reverse().map((s) => ({
        id: s.id, conversation_id: s.id, title: s.topic?.title ?? "Mes points faibles",
        started_at: "2026-12-26T09:15:00Z", message_count: s.messages.length,
      }))],
    ["post", /^\/grammar\/sessions\/(\d+)\/answer\/$/, ([at], { drill_item_id: item, user_answer: given }) => {
      const round = roundOf(at);
      if (round.completed) throw refuse(400, { code: "session_over" });
      const question = round.questions.find((q) => q.id === item);
      if (!(item in round.given)) round.given[item] = given;
      const first = round.given[item];
      return {
        ok: true, correct: same(first, question.answer), spelling: null, user_answer: first,
        already_answered: first !== given, correct_answer: question.answer, explanation: question.why,
      };
    }],
    ["post", /^\/grammar\/sessions\/(\d+)\/complete\/$/, ([at]) => {
      const round = roundOf(at);
      round.completed = true;
      return { ...roundBody(round).result, xp_earned: 20 };
    }],
    ["post", /^\/assistant\/chat\/$/, (_, given) => chat(given)],
  ];

  return {
    // `undefined` for an address that is not the coach's.
    answer(method, path, given) {
      for (const [verb, pattern, reply] of ROUTES) {
        const found = verb === method && pattern.exec(path);
        if (found) return structuredClone(reply(found.slice(1), given ?? {}));
      }
      return undefined;
    },
    sessions,
  };
}
