import { tokenOwner } from "./tokenOwner";

/*
 * The chat messages of Ask and the agents that are not known to have been
 * answered: what the learner typed, kept from the moment it is sent until its
 * answer arrives. Leaving the page, closing the tab or losing the line then
 * loses no words: the page puts them back in its field when it opens again
 * (hooks/useUnsentChat.js). It never sends them by itself.
 *
 * On this device only (localStorage, so that it outlives the tab), per
 * learner, a day at most (send_once.py remembers as long whether a send was
 * stored), and all of it goes at sign-out, which deleting the account does too.
 * An entry: { id, place, text, chat, level, at, key, what, failed }. `level` is
 * the tutor's level chosen with it, null without a choice. `key` and `what`
 * name the send for the server (api/assistant.js); `failed` says that it is
 * known not to have been stored.
 */
const PREFIX = "lingaru:unsent-chat:";
const DAY_MS = 24 * 60 * 60 * 1000;
const MOST = 10;

// The entry of the send about to go: api/assistant.js names it (nameSend) in
// the same step.
let sending = null;

const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/** The learner signed in on this device now (another tab may change it), or null: then nothing is kept. */
export const learnerNow = () => tokenOwner(localStorage.getItem("access_token") ?? "");

function storageKey() {
  const owner = learnerNow();
  return owner && PREFIX + owner;
}

function read(name = storageKey()) {
  try {
    const list = JSON.parse(localStorage.getItem(name) ?? "[]");
    return Array.isArray(list) ? list.filter((entry) => Date.now() - entry.at < DAY_MS) : [];
  } catch {
    return [];
  }
}

function write(list, name = storageKey()) {
  try {
    if (!name) return;
    if (list.length) localStorage.setItem(name, JSON.stringify(list.slice(-MOST)));
    else localStorage.removeItem(name);
  } catch {
    // storage full or unavailable: the words are only in the field then
  }
}

// The names under which something is kept, of every learner of this device.
const names = () =>
  Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((name) => name?.startsWith(PREFIX));

/** As the app starts: what is older than a day goes, of every learner, not only of the one signed in. */
export function sweepUnsent() {
  try {
    names().forEach((name) => write(read(name), name));
  } catch {
    // storage unavailable: nothing was kept
  }
}

export const findUnsent = (id) => read().find((entry) => entry.id === id) ?? null;

/** The oldest one of a page, or null. */
export const nextUnsent = (place) => read().find((entry) => entry.place === place) ?? null;

export const dropUnsent = (id) => write(read().filter((entry) => entry.id !== id));

/** Changes an entry that is still there: one that was answered, or dropped at sign-out, stays gone. */
export function changeUnsent(id, changes) {
  sending = null; // what is kept as failed is not about to go
  write(read().map((entry) => (entry.id === id ? { ...entry, ...changes } : entry)));
}

/** Keeps a message as it is sent; `id` when it was kept before. Answers its id, or null without text. */
export function keepUnsent({ id = null, place, text, chat = null, level = null }) {
  sending = null;
  if (!text) return null;
  const before = id && findUnsent(id);
  const entry = { ...before, id: before?.id ?? newId(), place, text, chat, level, at: Date.now(), failed: false };
  write([...read().filter((other) => other.id !== entry.id), entry]);
  sending = entry.id;
  return entry.id;
}

/*
 * The key of a send. The same thing sent again after a failure keeps its key,
 * so the server gives the answer that was lost instead of storing the message
 * twice. `what` is all that makes a send the same: compared part by part in
 * this page, and as text with the kept entry after a reload. A text is the
 * same only as the very next send (later on, the same words are a new
 * message); a picture or a recording is the same file whenever it is sent.
 */
let failedSend = null;
let failedFiles = new WeakMap();
const fileIn = (what) => what.find((part) => part instanceof Blob);
// Ends the sends still running at sign-out.
let running = new AbortController();

export const sendSignal = () => running.signal;

export function nameSend(what) {
  const entry = sending && findUnsent(sending);
  sending = null;
  const file = fileIn(what);
  const text = file ? null : JSON.stringify(what);
  const before = file ? failedFiles.get(file) : failedSend;
  const again = before?.what.length === what.length && before.what.every((part, i) => part === what[i]);
  const key = (again && before.key) || (text && entry?.what === text && entry.key) || newId();
  failedSend = null;
  if (file) failedFiles.delete(file);
  if (entry) changeUnsent(entry.id, { key, what: text });
  return key;
}

/** `learner` is who sent it: nothing is remembered once that is no longer who is signed in. */
export const sendFailed = (what, key, learner) => {
  if (learner !== learnerNow()) return;
  const file = fileIn(what);
  if (file) failedFiles.set(file, { what, key });
  else failedSend = { what, key };
};

/** At sign-out: every learner's, what this page remembers, and the sends still running. */
export function dropAllUnsent() {
  sending = null;
  failedSend = null;
  failedFiles = new WeakMap();
  running.abort();
  running = new AbortController();
  try {
    names().forEach((name) => localStorage.removeItem(name));
  } catch {
    // storage unavailable: nothing was kept
  }
}
