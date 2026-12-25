import { userRoutes } from "./users";

/*
 * Today's flashcards (/practice/srs) and the moments of their page that only
 * come after some answers. A frame picks a scene in its route
 * (/practice/srs?scene=done); without one it is a normal day. A scene may
 * `press` keys once its first card shows, as the learner would.
 */

// Six made-up cards per learner, the fields the page reads.
const card = (french, english, pronunciation, example_sentence) => ({ french, english, pronunciation, example_sentence });
const WORDS = {
  fr: [
    card("la bibliothèque", "library", "bi.bli.jɔ.tɛk", "J'emprunte trois livres à la bibliothèque."),
    card("le marché", "market", "maʁ.ʃe", "Camille fait ses courses au marché le dimanche."),
    card("la gare", "station", "ɡaʁ", ""),
    card("emprunter", "to borrow", "ɑ̃.pʁœ̃.te", "Tu peux emprunter mon parapluie."),
    card("le pont", "bridge", "pɔ̃", "Le pont traverse la rivière."),
    card("doucement", "gently", "dus.mɑ̃", ""),
  ],
  en: [
    card("emprunter", "to borrow", "ˈbɒr.əʊ", "Can I borrow your umbrella?"),
    card("le marché", "market", "ˈmɑː.kɪt", "Léa buys bread at the market."),
    card("la gare", "station", "ˈsteɪ.ʃən", ""),
    card("le pont", "bridge", "brɪdʒ", "The bridge crosses the river."),
    card("doucement", "gently", "ˈdʒent.li", ""),
    card("la bibliothèque", "library", "ˈlaɪ.brər.i", "I study at the library on Saturdays."),
  ],
};

const SCENES = {
  day: { reviews: 12, fresh: 5 },
  new: { reviews: 0, fresh: 5 },
  last: { reviews: 2, fresh: 0, press: " 3 " },
  done: { reviews: 2, fresh: 1, press: " 3 1 3 3", after: { done: 17 } },
  waiting: { reviews: 3, fresh: 0, press: " 3 2 3", after: { done: 60, waiting: 140, more: true } },
  nothing: { reviews: 0, fresh: 0, after: { next_day: 3 } },
  offline: { reviews: 3, fresh: 1, press: " 3 1 ", offline: true },
};

// The scene in the frame's route, or the usual one.
export function sceneOf(scenes, usual) {
  const route = new URLSearchParams(window.location.search).get("frame") ?? "";
  const name = new URLSearchParams(route.split("?")[1]).get("scene");
  return Object.hasOwn(scenes, name ?? "") ? name : usual;
}
const sceneName = () => sceneOf(SCENES, "day");

// The learner's own day, so many days from now, as the API writes it.
function dayFromNow(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
}

// What a scene's learner did so far in this frame.
let played = {};
const playedOf = (name) => {
  if (played.name !== name) played = { name, answered: new Set(), pressed: false, cleared: false };
  return played;
};

function pressKeys(keys) {
  const next = (left) => {
    if (!left) return;
    // A card is ready for a key when the one before has flown off.
    const front = document.querySelector("[data-card-front]");
    if (front) window.dispatchEvent(new KeyboardEvent("keydown", { key: left[0], bubbles: true, cancelable: true }));
    setTimeout(next, 450, front ? left.slice(1) : left);
  };
  setTimeout(next, 450, keys);
}

function due({ learner, params }) {
  const name = sceneName();
  const { reviews, fresh, press, after = {} } = SCENES[name];
  const state = playedOf(name);
  const more = Number(params?.more) || 0;
  const total = reviews + fresh;
  const first = more ? 1000 : 1;
  const count = more || total;
  const cards = Array.from({ length: count }, (_, i) => ({ id: first + i, ...WORDS[learner][i % 6] }))
    .filter(({ id }) => !state.answered.has(id));
  const finished = cards.length === 0;
  if (press && !state.pressed) {
    state.pressed = true;
    pressKeys(press);
  }
  const newLeft = more ? 0 : Math.min(fresh, cards.length);
  return {
    cards,
    count: cards.length,
    plan: {
      reviews: cards.length - newLeft,
      new: newLeft,
      done: finished ? after.done ?? total : state.answered.size,
      waiting: after.waiting ?? 0,
      finished,
      next_day: finished ? dayFromNow(after.next_day ?? 1) : null,
      more: finished && Boolean(after.more),
    },
  };
}

const user = userRoutes.find((route) => route.method === "get");

export const flashcardRoutes = [
  { method: "get", path: "/progress/srs/due/", reply: due },
  {
    method: "post",
    path: "/progress/srs/review/",
    reply: ({ body }) => {
      const name = sceneName();
      if (SCENES[name].offline) throw new Error("UI kit: no connection in this scene");
      if (body.rating !== "again") playedOf(name).answered.add(body.card_id);
      return {};
    },
  },
  {
    method: "post",
    path: "/progress/srs/undo/",
    reply: ({ body }) => {
      playedOf(sceneName()).answered.delete(body.card_id);
      return {};
    },
  },
  // The learner without a connection is someone else, as the answers that wait
  // are kept in the browser per learner; what an earlier look left there goes.
  {
    ...user,
    reply: (request) => {
      if (!SCENES[sceneName()].offline) return user.reply(request);
      const state = playedOf(sceneName());
      if (!state.cleared) localStorage.removeItem("lingaru:flashcard-answers:900");
      state.cleared = true;
      return { ...user.reply(request), id: 900 };
    },
  },
];
