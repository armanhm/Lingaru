import { useState } from "react";

// The preferences of Learning and Games, with what each is until it is chosen.
const DEFAULT_PREFS = {
  srs_new_per_day: 5,
  srs_target: 90,
  quiz_questions: 10,
  conjugation_questions: 15,
  dictation_rounds: 5,
  show_pronunciation: true,
  autoplay_audio: false,
  show_example_sentences: true,
  quiz_difficulty: "mixed",
  coaching_tips: true,
  daily_reminder: false,
  missing_letter_rounds: 8,
  word_scramble_rounds: 8,
  word_scramble_timer: 30,
  match_pairs_count: 6,
  match_pairs_preview: 3,
  gender_snap_rounds: 10,
  speed_round_questions: 12,
  speed_round_timer: 45,
  listening_challenge_rounds: 8,
};

// The account's fields, as the forms of Settings hold them.
function fieldsOf(user) {
  const preferences = user?.preferences || {};
  return {
    username: user?.username || "",
    email: user?.email || "",
    dailyGoal: user?.daily_goal_minutes || 15,
    targetLevel: user?.target_level || "B1",
    city: user?.city || "",
    timezone: user?.timezone || "Europe/Paris",
    tcfTarget: user?.tcf_target_nclc == null ? "" : String(user.tcf_target_nclc),
    tcfDate: user?.tcf_exam_date || "",
    mode: user?.mode || "general",
    proficiency: user?.proficiency_level || "B1",
    correctChat: user?.correct_chat_messages ?? true,
    prefs: Object.fromEntries(
      Object.entries(DEFAULT_PREFS).map(([key, fallback]) => [key, preferences[key] ?? fallback]),
    ),
  };
}

// `next` for every field that still has its `saved` value; an edit stays.
function keepEdits(form, saved, next) {
  const pick = (a, b, c) => Object.fromEntries(Object.keys(a).map((key) => [key, a[key] === b[key] ? c[key] : a[key]]));
  return { ...pick(form, saved, next), prefs: pick(form.prefs, saved.prefs, next.prefs) };
}

/*
 * The fields of Settings that wait for a Save button, for all its sections.
 *
 * `form` is what the page shows, `saved` what the server holds. A field that
 * differs is an edit. The account is read again after every save, here or in
 * another part of the app: fields without an edit then take the new value, and
 * edits stay until their own section is saved. Another account starts afresh.
 *
 * `edit(key, value)` and `editPref(key, value)` change a field.
 * `markSaved(sent, kept)` follows a save: `sent` holds the fields as they were
 * sent, `kept` those the server stored in another form (a city's full name).
 */
export function useAccountForm(user) {
  const [state, setState] = useState(() => {
    const fields = fieldsOf(user);
    return { user, form: fields, saved: fields };
  });

  let shown = state;
  if (user && user !== state.user) {
    const next = fieldsOf(user);
    const same = state.user && state.user.id === user.id;
    shown = { user, form: same ? keepEdits(state.form, state.saved, next) : next, saved: next };
    setState(shown);
  }

  const setForm = (change) => setState((s) => ({ ...s, form: { ...s.form, ...change(s.form) } }));

  return {
    form: shown.form,
    saved: shown.saved,
    edit: (key, value) => setForm(() => ({ [key]: value })),
    editPref: (key, value) => setForm((form) => ({ prefs: { ...form.prefs, [key]: value } })),
    markSaved: (sent, kept = {}) =>
      setState((s) => {
        // Text typed while the save ran is an edit of its own.
        const before = { ...s.saved, ...sent };
        const saved = { ...before, ...kept };
        return { ...s, form: keepEdits(s.form, before, saved), saved };
      }),
  };
}
