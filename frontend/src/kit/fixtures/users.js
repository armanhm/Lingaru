import i18n from "../../i18n";
import { KIT_HISTORIES } from "./firstPage";

// Made-up learners only. Camille learns French in Toronto; Léa learns English.
// The app language follows the control bar, so the saved one is the current one.
const base = {
  telegram_id: null,
  target_level: "B1",
  daily_goal_minutes: 15,
  preferences: { daily_reminder: true },
  mode: "general",
  proficiency_level: "B1",
  city: "Toronto",
  city_lat: 43.65,
  city_lon: -79.38,
  timezone: "America/Toronto",
  tcf_target_nclc: null,
  tcf_exam_date: null,
  date_joined: "2026-09-02T14:00:00Z",
  is_staff: false,
  has_password: true,
};

// An exam seven weeks away, so Progress shows its countdown.
const examDate = (() => {
  const d = new Date();
  d.setDate(d.getDate() + 47);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
})();

export const LEARNERS = {
  fr: {
    ...base,
    id: 1,
    username: "camille",
    first_name: "Camille",
    email: "camille@example.com",
    native_language: "en",
    target_language: "fr",
    tcf_exam_date: examDate,
  },
  en: {
    ...base,
    id: 2,
    username: "lea",
    first_name: "Léa",
    email: "lea@example.com",
    native_language: "fr",
    target_language: "en",
    city: "Montréal",
    city_lat: 45.5,
    city_lon: -73.57,
  },
};

// The preferences a frame saved (Settings or Today Customize), kept for the
// frame's life so the next read of the user has them: a menu moved in Settings
// or a widget layout saved on Today stays saved. A frame may start with the
// menu elsewhere (?menu=top|left) or a learner mode (?mode=exam|agentic).
let savedPreferences = null;
let kitMode = null;
let kitHistory = null;

export function setKitPreferences(preferences) {
  savedPreferences = preferences ? { ...preferences } : null;
}

export function setKitMode(mode) {
  kitMode = mode === "exam" || mode === "agentic" ? mode : null;
}

export function getKitMode() {
  return kitMode;
}

// How long the frame's learner has practised (?history=, fixtures/firstPage.js).
export function setKitHistory(history) {
  kitHistory = Object.hasOwn(KIT_HISTORIES, history ?? "") ? history : null;
}

export function getKitHistory() {
  return kitHistory;
}

const withSaved = (user) => {
  let out = kitHistory ? { ...user, ...KIT_HISTORIES[kitHistory].user } : user;
  if (kitMode === "exam") out = { ...out, mode: "exam", tcf_target_nclc: 7 };
  else if (kitMode === "agentic") out = { ...out, mode: "agentic" };
  if (savedPreferences) out = { ...out, preferences: { ...out.preferences, ...savedPreferences } };
  return out;
};

export const userRoutes = [
  { method: "get", path: "/users/me/", reply: ({ learner }) => withSaved({ ...LEARNERS[learner], ui_language: i18n.language }) },
  {
    method: "patch",
    path: "/users/me/",
    reply: ({ learner, body }) => {
      if (body?.preferences) setKitPreferences(body.preferences);
      return withSaved({ ...LEARNERS[learner], ...body });
    },
  },
];
