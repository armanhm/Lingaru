import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../contexts/AuthContext";
import { useSky } from "../contexts/SkyContext";
import { useToast } from "../contexts/ToastContext";
import client from "../api/client";
import {
  listMemoryNotes,
  createMemoryNote,
  updateMemoryNote,
  deleteMemoryNote,
} from "../api/memory";
import { Button, Checkbox, Dialog, GLASS_FOCUS, Input, Select, Switch, Textarea, cx } from "../components/ui";
import {
  ChoiceList,
  Segmented,
  SettingsGroup,
  SettingsLayout,
  SettingsRow,
  Stepper,
  SETTINGS_FIELD,
} from "../components/patterns/settings";
import { PageState } from "../components/patterns";
import ModePicker from "../components/settings/ModePicker";
import InterestsGroup from "../components/settings/InterestsGroup";
import { DeleteAccount } from "../components/settings/DeleteAccount";
import { DownloadData } from "../components/settings/DownloadData";
import { useDataDownload } from "../components/settings/useDataDownload";
import { ThemePicker } from "../components/settings/ThemePicker";
import { cardsADay } from "../lib/flashcardWork";
import { formatRelative } from "../lib/relativeTime";
import { NCLC_TARGETS, targetBand } from "../lib/tcf";
import { ErrorIcon, PlusIcon, WarningIcon } from "../components/icons";
import { useMenuGlass } from "../hooks/useMenuGlass";
import { setSavedMenuPosition, useSavedMenuPosition } from "../hooks/useMenuPosition";
import { MENU_POSITIONS } from "../lib/menuPosition";

// Each language named in itself, marked with its language for screen readers.
const UI_LANGUAGE_OPTIONS = [
  { value: "en", label: "English", lang: "en" },
  { value: "fr", label: "Français", lang: "fr" },
];

// The CEFR levels (levels.* in the locales); the mode's level also offers
// "unsure".
const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];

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

// The new flashcards a day the server accepts (SRS_NEW_PER_DAY_CHOICES).
const NEW_WORDS = [0, 5, 10, 20];

// How sure a learner can choose to be of a flashcard (SRS_TARGET_CHOICES).
const TARGETS = [85, 90, 95];

// The seven sections, in the order of the old tabs; each opens at
// /settings/<key>.
const SECTIONS = [
  { key: "profile", labelKey: "settings.tabs.profile" },
  { key: "appearance", labelKey: "settings.tabs.appearance" },
  { key: "learning", labelKey: "settings.tabs.learning" },
  { key: "games", labelKey: "settings.tabs.games" },
  { key: "security", labelKey: "settings.tabs.security" },
  { key: "memory", labelKey: "settings.tabs.memory" },
  { key: "mode", labelKey: "settings.tabs.mode" },
];
const SECTION_KEYS = SECTIONS.map((s) => s.key);

// Each mini game's options, one group per game; the titles are
// settings.games.groups.<key>, each row's label and hint
// settings.games.rows.<preference>.
const GAME_GROUPS = [
  {
    key: "wordScramble",
    rows: [
      { key: "word_scramble_rounds", min: 3, max: 20, step: 1 },
      { key: "word_scramble_timer", min: 10, max: 60, step: 5 },
    ],
  },
  {
    key: "matchPairs",
    rows: [
      { key: "match_pairs_count", min: 4, max: 10, step: 1 },
      { key: "match_pairs_preview", min: 1, max: 10, step: 1 },
    ],
  },
  { key: "genderSnap", rows: [{ key: "gender_snap_rounds", min: 5, max: 20, step: 1 }] },
  { key: "missingLetter", rows: [{ key: "missing_letter_rounds", min: 3, max: 20, step: 1 }] },
  {
    key: "speedRound",
    rows: [
      { key: "speed_round_questions", min: 5, max: 30, step: 1 },
      { key: "speed_round_timer", min: 15, max: 120, step: 5 },
    ],
  },
  { key: "listeningChallenge", rows: [{ key: "listening_challenge_rounds", min: 3, max: 20, step: 1 }] },
];

// A label above a field inside a block (the password change, the notes).
const BLOCK_LABEL = "mb-1.5 block text-small font-medium text-fg";

function MemoryPanel() {
  const { t, i18n } = useTranslation();
  const { showToast } = useToast();
  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [draft, setDraft] = useState({ content: "", category: "other" });
  const [adding, setAdding] = useState(false);
  const [recentlyDeleted, setRecentlyDeleted] = useState(null);

  const fetchNotes = useCallback(() => listMemoryNotes({ includeInactive })
    .then((res) => setNotes(res.data || []))
    .catch(() => showToast(t("settings.memory.errorToast"), "error"))
    .finally(() => setLoading(false)), [includeInactive, showToast, t]);

  useEffect(() => {
    fetchNotes();
  }, [fetchNotes]);

  // After a change to the notes: the list shows loading while it is read again.
  const refresh = () => {
    setLoading(true);
    return fetchNotes();
  };

  // Clear any pending undo-toast timer if the component unmounts while
  // the 5s window is still open, avoiding setState on an unmounted tree.
  useEffect(() => {
    return () => {
      if (recentlyDeleted?.timeoutId) clearTimeout(recentlyDeleted.timeoutId);
    };
  }, [recentlyDeleted]);

  const grouped = useMemo(() => {
    const acc = { goal: [], preference: [], background: [], weakness: [], other: [] };
    for (const n of notes) {
      if (acc[n.category]) acc[n.category].push(n);
      else acc.other.push(n);
    }
    return acc;
  }, [notes]);

  const handleAdd = async () => {
    if (!draft.content.trim() || saving) return;
    setSaving(true);
    try {
      await createMemoryNote({ content: draft.content.trim(), category: draft.category });
      setDraft({ content: "", category: "other" });
      setAdding(false);
      await refresh();
    } catch {
      showToast(t("settings.memory.errorToast"), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (id) => {
    if (!draft.content.trim() || saving) return;
    setSaving(true);
    try {
      await updateMemoryNote(id, { content: draft.content.trim(), category: draft.category });
      setEditingId(null);
      setDraft({ content: "", category: "other" });
      await refresh();
    } catch {
      showToast(t("settings.memory.errorToast"), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (note) => {
    if (saving) return;
    setSaving(true);
    try {
      await deleteMemoryNote(note.id);
      if (recentlyDeleted?.timeoutId) clearTimeout(recentlyDeleted.timeoutId);
      const timeoutId = setTimeout(() => setRecentlyDeleted(null), 5000);
      setRecentlyDeleted({ note, timeoutId });
      await refresh();
    } catch {
      showToast(t("settings.memory.errorToast"), "error");
    } finally {
      setSaving(false);
    }
  };

  const handleUndo = async () => {
    if (!recentlyDeleted || saving) return;
    setSaving(true);
    try {
      await updateMemoryNote(recentlyDeleted.note.id, { is_active: true });
      if (recentlyDeleted.timeoutId) clearTimeout(recentlyDeleted.timeoutId);
      setRecentlyDeleted(null);
      await refresh();
    } catch {
      showToast(t("settings.memory.errorToast"), "error");
    } finally {
      setSaving(false);
    }
  };

  const startEdit = (note) => {
    setEditingId(note.id);
    setDraft({ content: note.content, category: note.category });
    setAdding(false);
  };

  const CATEGORIES = ["goal", "preference", "background", "weakness", "other"];
  const categoryOptions = CATEGORIES.map((c) => (
    <option key={c} value={c}>{t(`settings.memory.categories.${c}`)}</option>
  ));

  return (
    <>
      <SettingsGroup title={t("settings.memory.title")} description={t("settings.memory.subtitle")}>
        {/* The notes editor: a block inside the panel. */}
        <div className="space-y-6 py-4">
          {!adding ? (
            <Button
              variant="secondary"
              iconLeft={<PlusIcon mono size={18} />}
              onClick={() => { setAdding(true); setEditingId(null); setDraft({ content: "", category: "other" }); }}
            >
              {t("settings.memory.addNote")}
            </Button>
          ) : (
            <div className="space-y-3 rounded-xl border border-line p-4">
              <div className="flex flex-wrap items-center gap-2">
                <label htmlFor="memory-new-category" className="text-small font-medium text-fg">
                  {t("settings.memory.categoryLabel")}
                </label>
                <Select
                  id="memory-new-category"
                  value={draft.category}
                  onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                  wrapperClassName="w-48"
                >
                  {categoryOptions}
                </Select>
              </div>
              <Textarea
                value={draft.content}
                onChange={(e) => setDraft({ ...draft, content: e.target.value })}
                maxLength={500}
                rows={3}
                aria-label={t("settings.memory.contentLabel")}
                placeholder={t("settings.memory.placeholderExample")}
              />
              <div className="flex justify-end gap-2">
                <Button variant="quiet" onClick={() => { setAdding(false); setDraft({ content: "", category: "other" }); }}>
                  {t("settings.memory.cancel")}
                </Button>
                <Button onClick={handleAdd} disabled={!draft.content.trim() || saving}>
                  {saving ? t("settings.memory.saving") : t("settings.memory.save")}
                </Button>
              </div>
            </div>
          )}

          {loading ? (
            <PageState kind="loading" on="panel" />
          ) : notes.length === 0 ? (
            <PageState kind="empty" on="panel" message={t("settings.memory.empty")} />
          ) : (
            CATEGORIES.map((cat) => {
              const items = grouped[cat];
              if (!items || items.length === 0) return null;
              return (
                <div key={cat}>
                  <h4 className="m-0 mb-2 text-small font-semibold text-fg-2">
                    {t(`settings.memory.categories.${cat}`)}
                  </h4>
                  <ul className="m-0 list-none space-y-2 p-0">
                    {items.map((note) => (
                      <li
                        key={note.id}
                        className={cx("rounded-xl border border-line p-3", !note.is_active && "opacity-50")}
                      >
                        {editingId === note.id ? (
                          <div className="space-y-2">
                            <Select
                              value={draft.category}
                              onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                              aria-label={t("settings.memory.categoryLabel")}
                              wrapperClassName="w-48"
                            >
                              {categoryOptions}
                            </Select>
                            <Textarea
                              value={draft.content}
                              onChange={(e) => setDraft({ ...draft, content: e.target.value })}
                              maxLength={500}
                              rows={2}
                              aria-label={t("settings.memory.contentLabel")}
                            />
                            <div className="flex justify-end gap-2">
                              <Button
                                variant="quiet"
                                size="sm"
                                onClick={() => { setEditingId(null); setDraft({ content: "", category: "other" }); }}
                              >
                                {t("settings.memory.cancel")}
                              </Button>
                              <Button size="sm" onClick={() => handleSaveEdit(note.id)} disabled={!draft.content.trim() || saving}>
                                {saving ? t("settings.memory.saving") : t("settings.memory.save")}
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <p className="m-0 text-body text-fg [overflow-wrap:anywhere]">{note.content}</p>
                              <p className="m-0 mt-1 text-small text-fg-2">
                                {note.source === "user"
                                  ? t("settings.memory.sourceUser")
                                  : t("settings.memory.sourceAssistant")} · {formatRelative(note.updated_at, i18n.language)}
                              </p>
                            </div>
                            <div className="flex shrink-0 gap-1">
                              <Button variant="quiet" size="sm" onClick={() => startEdit(note)}>
                                {t("settings.memory.edit")}
                              </Button>
                              {note.is_active && (
                                <Button
                                  variant="quiet"
                                  size="sm"
                                  onClick={() => handleDelete(note)}
                                  disabled={saving}
                                  className="text-err hover:text-err"
                                >
                                  {t("settings.memory.delete")}
                                </Button>
                              )}
                            </div>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })
          )}
        </div>
        <div className="py-2">
          <Checkbox
            id="memory-show-inactive"
            checked={includeInactive}
            onChange={(e) => { setLoading(true); setIncludeInactive(e.target.checked); }}
            label={t("settings.memory.showInactive")}
          />
        </div>
      </SettingsGroup>

      {/* Outside the glass panel: its backdrop filter would become the
          containing block of this fixed toast. */}
      {recentlyDeleted && (
        <div
          role="status"
          className="fixed bottom-[calc(var(--menu-clearance)+0.5rem)] right-6 z-50 flex items-center gap-3 rounded-2xl border border-line bg-card py-1 pl-4 pr-1 text-small text-fg shadow-card-elevated"
        >
          <span>{t("settings.memory.removed")}</span>
          <button
            type="button"
            onClick={handleUndo}
            disabled={saving}
            className={cx(
              "min-h-11 rounded-full px-3 font-semibold text-accent-strong underline underline-offset-2 disabled:opacity-50",
              GLASS_FOCUS,
            )}
          >
            {t("settings.memory.undo")}
          </button>
        </div>
      )}
    </>
  );
}

// Every IANA zone the browser knows; a short list when it cannot say.
function timezoneOptions(current) {
  let zones = [];
  try {
    zones = Intl.supportedValuesOf("timeZone");
  } catch {
    zones = ["Europe/Paris", "Europe/London", "America/New_York", "Asia/Tokyo"];
  }
  return zones.includes(current) ? zones : [current, ...zones];
}

// "/start" in the not-linked line is a command to type: shown as code.
function withCommand(text, command) {
  const at = text.indexOf(command);
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <code className="rounded-sm bg-(--sheet-fill) px-1.5 py-0.5 font-mono text-small">{command}</code>
      {text.slice(at + command.length)}
    </>
  );
}

export default function Settings() {
  const { user, refreshUser } = useAuth();
  const { theme, setTheme, sceneTime, setSceneTime } = useSky();
  const { showToast } = useToast();
  const { t, i18n } = useTranslation();
  const { section } = useParams();
  const location = useLocation();

  // Profile
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [dailyGoal, setDailyGoal] = useState(15);
  const [targetLevel, setTargetLevel] = useState("B1");
  const [targetLanguage, setTargetLanguage] = useState("fr");
  const [pendingLanguage, setPendingLanguage] = useState(null);
  const [profileSaving, setProfileSaving] = useState(false);
  const [city, setCity] = useState("");
  const [cityError, setCityError] = useState(null);
  const [timezone, setTimezone] = useState("Europe/Paris");
  const [tcfTarget, setTcfTarget] = useState("");
  const [tcfDate, setTcfDate] = useState("");
  // What the server holds now, so a change back to an older value is sent.
  const [saved, setSaved] = useState({ city: "", timezone: "Europe/Paris" });

  // Mode & proficiency, set during onboarding, editable here.
  const [mode, setMode] = useState("general");
  const [proficiency, setProficiency] = useState("B1");
  const [modeSaving, setModeSaving] = useState(false);

  // UI language (en / fr). Stored on the user, applied via LanguageProvider.
  const [uiLanguage, setUiLanguage] = useState(i18n.language?.split("-")[0] || "en");
  const [uiLanguageSaving, setUiLanguageSaving] = useState(false);

  // Preferences
  const [prefs, setPrefs] = useState(DEFAULT_PREFS);
  // Correct my messages in chat: a user field, saved with the Learning preferences.
  const [correctChat, setCorrectChat] = useState(true);
  const [prefsSaving, setPrefsSaving] = useState(false);

  // Where the glass menu sits on a wide screen (hooks/useMenuPosition.js).
  const menuPosition = useSavedMenuPosition();
  const [clearGlass, setClearGlass] = useMenuGlass();
  // A save in flight: a second choice waits for it. The radios stay enabled,
  // so keyboard focus never drops to the page.
  const menuSaving = useRef(false);

  // Password
  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState(null);

  // The learner's data as a file: one download for its group and the delete dialog.
  const download = useDataDownload();

  // The form is filled from the profile, and again whenever the profile changes.
  const [shownUser, setShownUser] = useState(null);
  if (user !== shownUser) {
    setShownUser(user);
    if (user) {
      setUsername(user.username || "");
      setEmail(user.email || "");
      setDailyGoal(user.daily_goal_minutes || 15);
      setTargetLevel(user.target_level || "B1");
      setTargetLanguage(user.target_language || "fr");
      setCity(user.city || "");
      setTimezone(user.timezone || "Europe/Paris");
      setTcfTarget(user.tcf_target_nclc == null ? "" : String(user.tcf_target_nclc));
      setTcfDate(user.tcf_exam_date || "");
      setSaved({ city: user.city || "", timezone: user.timezone || "Europe/Paris" });
      setMode(user.mode || "general");
      setProficiency(user.proficiency_level || "B1");
      setUiLanguage(user.ui_language || i18n.language?.split("-")[0] || "en");
      setPrefs({ ...DEFAULT_PREFS, ...(user.preferences || {}) });
      setCorrectChat(user.correct_chat_messages ?? true);
    }
  }

  const setPref = (key, val) => setPrefs((p) => ({ ...p, [key]: val }));

  const handleProfileSave = async (e) => {
    e.preventDefault();
    setProfileSaving(true);
    setCityError(null);
    try {
      const body = { username, email, daily_goal_minutes: dailyGoal, target_level: targetLevel };
      if (city.trim() !== saved.city) body.city = city.trim();
      if (timezone !== saved.timezone) body.timezone = timezone;
      if (targetLanguage === "fr") {
        body.tcf_target_nclc = tcfTarget === "" ? null : Number(tcfTarget);
        body.tcf_exam_date = tcfDate || null;
      }
      const res = await client.patch("/users/me/", body);
      // The server may correct the name ("lyon" becomes "Lyon, ...").
      const savedCity = typeof res?.data?.city === "string" ? res.data.city : city.trim();
      setCity(savedCity);
      setSaved({ city: savedCity, timezone });
      refreshUser?.()?.catch?.(() => {});
      showToast(t("settings.profile.savedToast"), "success");
    } catch (err) {
      if (err.response?.data?.city) {
        setCityError(t("settings.profile.cityNotFound"));
        return;
      }
      const detail =
        err.response?.data?.username?.[0] ||
        err.response?.data?.email?.[0] ||
        err.response?.data?.detail ||
        t("settings.profile.errorFallback");
      showToast(detail, "error");
    } finally {
      setProfileSaving(false);
    }
  };

  const handleModeSave = async () => {
    setModeSaving(true);
    try {
      await client.patch("/users/me/", { mode, proficiency_level: proficiency });
      await refreshUser();
      showToast(t(`modes.${mode}.title`), "success");
    } catch {
      showToast(t("settings.mode.errorToast"), "error");
    } finally {
      setModeSaving(false);
    }
  };

  const handleLanguageChange = async (next) => {
    if (next === uiLanguage) return;
    setUiLanguage(next);
    // Apply immediately so the user sees the change before the request
    // returns. LanguageProvider will reconcile after refreshUser() too.
    i18n.changeLanguage(next);
    setUiLanguageSaving(true);
    try {
      await client.patch("/users/me/", { ui_language: next });
      await refreshUser();
      showToast(t("settings.language.savedToast"), "success");
    } catch {
      showToast(t("settings.language.errorToast"), "error");
    } finally {
      setUiLanguageSaving(false);
    }
  };

  const handleTargetLanguageChange = (newLang) => {
    if (newLang === targetLanguage) return;
    setPendingLanguage(newLang);
  };

  const confirmLanguageSwitch = async () => {
    if (!pendingLanguage) return;
    try {
      // Collapse ui_language onto target_language: when the learner is
      // practicing English, the entire app chrome is in English too.
      // No bilingual UI. The decoupled "interface language" toggle is
      // retired in favor of one source of truth.
      await client.patch("/users/me/", {
        target_language: pendingLanguage,
        ui_language: pendingLanguage,
      });
      // Soft reload so all content lists refetch with the new language.
      window.location.reload();
    } catch {
      showToast(t("settings.profile.targetLanguageErrorToast"), "error");
      setPendingLanguage(null);
    }
  };

  const cancelLanguageSwitch = () => setPendingLanguage(null);

  const handlePrefsSave = async () => {
    setPrefsSaving(true);
    try {
      // Only the keys this form owns: the server merges preferences, so a stale
      // tab never sends back an old menu_position or today_widgets.
      const owned = Object.fromEntries(Object.keys(DEFAULT_PREFS).map((key) => [key, prefs[key]]));
      await client.patch("/users/me/", { preferences: owned, correct_chat_messages: correctChat });
      await refreshUser();
      showToast(t("settings.prefs.savedToast"), "success");
    } catch {
      showToast(t("settings.prefs.errorToast"), "error");
    } finally {
      setPrefsSaving(false);
    }
  };

  // The menu moves the moment the learner chooses; only the place is sent
  // (the server merges preferences, so nothing else is touched, never unsaved
  // edits from Learning), and it is put back if the save fails.
  const handleMenuPosition = async (next) => {
    const before = menuPosition;
    if (next === before || menuSaving.current) return;
    menuSaving.current = true;
    setSavedMenuPosition(next);
    setPrefs((p) => ({ ...p, menu_position: next }));
    try {
      await client.patch("/users/me/", { preferences: { menu_position: next } });
      refreshUser?.()?.catch?.(() => {});
    } catch {
      setSavedMenuPosition(before);
      setPrefs((p) => ({ ...p, menu_position: before }));
      showToast(t("settings.menu.position.errorToast"), "error");
    } finally {
      menuSaving.current = false;
    }
  };

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    setPasswordError(null);
    if (newPassword !== confirmPassword) {
      setPasswordError(t("settings.security.passwordMismatch"));
      return;
    }
    setPasswordSaving(true);
    try {
      await client.put("/users/change-password/", {
        old_password: oldPassword,
        new_password: newPassword,
      });
      showToast(t("settings.security.passwordChangedToast"), "success");
      setOldPassword("");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      const detail =
        err.response?.data?.old_password ||
        err.response?.data?.new_password ||
        err.response?.data?.detail ||
        t("settings.security.passwordErrorFallback");
      setPasswordError(Array.isArray(detail) ? detail[0] : detail);
    } finally {
      setPasswordSaving(false);
    }
  };

  // Old links named the tab in a query or a hash (/settings?tab=memory,
  // /settings#memory): they open the section's own address. An unknown
  // section is the list.
  const legacy = new URLSearchParams(location.search).get("tab") || location.hash.slice(1);
  if (!section && SECTION_KEYS.includes(legacy)) return <Navigate to={`/settings/${legacy}`} replace />;
  if (section && !SECTION_KEYS.includes(section)) return <Navigate to="/settings" replace />;
  const current = section ?? null;

  const savePrefsButton = (
    <div className="mt-6 flex justify-end">
      <Button onClick={handlePrefsSave} disabled={prefsSaving}>
        {prefsSaving ? t("common.saving") : t("settings.prefs.save")}
      </Button>
    </div>
  );

  // A preference row's label and hint: settings.<section>.rows.<preference>.
  const rowText = (section, key) => ({
    label: t(`settings.${section}.rows.${key}.label`),
    hint: t(`settings.${section}.rows.${key}.hint`),
  });

  const stepperRow = (section, { key, min, max, step }) => {
    const { label, hint } = rowText(section, key);
    return (
      <SettingsRow
        key={key}
        label={label}
        hint={hint}
        control={<Stepper label={label} value={prefs[key]} onChange={(v) => setPref(key, v)} min={min} max={max} step={step} />}
      />
    );
  };

  const switchRow = (key) => (
    <SettingsRow
      {...rowText("learning", key)}
      htmlFor={`pref-${key}`}
      control={<Switch id={`pref-${key}`} checked={prefs[key]} onCheckedChange={(v) => setPref(key, v)} />}
    />
  );

  // Each of the two flashcard choices shows the work it means with the other.
  const newWords = prefs.srs_new_per_day ?? DEFAULT_PREFS.srs_new_per_day;
  const target = prefs.srs_target ?? DEFAULT_PREFS.srs_target;
  const cardsText = (sure, words) => t("settings.learning.rows.srs_new_per_day.cards", { count: cardsADay(sure, words) });

  const renderSection = (key) => {
    switch (key) {
      case "appearance":
        return (
          <>
            {/* The choice of theme is a block of its own under the group's title. */}
            <SettingsGroup title={t("settings.sky.title")} description={t("settings.sky.description")}>
              <div className="space-y-3 py-4">
                <ThemePicker
                  value={theme}
                  onChange={setTheme}
                  sceneTime={sceneTime}
                  onSceneTimeChange={setSceneTime}
                />
                <p className="m-0 text-small text-fg-2">{t("settings.sky.weatherNote")}</p>
                {!user?.city && <p className="m-0 text-small text-fg-2">{t("settings.sky.addCity")}</p>}
              </div>
            </SettingsGroup>

            {/* Where the menu sits; phones keep it at the bottom. */}
            <SettingsGroup title={t("settings.menu.title")}>
              <SettingsRow
                label={t("settings.menu.position.label")}
                hint={t("settings.menu.position.hint")}
                control={
                  <Segmented
                    label={t("settings.menu.position.label")}
                    options={MENU_POSITIONS.map((value) => ({ value, label: t(`settings.menu.position.${value}`) }))}
                    value={menuPosition}
                    onChange={handleMenuPosition}
                  />
                }
              />
              <SettingsRow
                label={t("settings.menu.clearGlass.label")}
                hint={t("settings.menu.clearGlass.hint")}
                htmlFor="menu-clear-glass"
                control={<Switch id="menu-clear-glass" checked={clearGlass} onCheckedChange={setClearGlass} />}
              />
            </SettingsGroup>
          </>
        );

      case "learning":
        return (
          <>
            <SettingsGroup title={t("settings.learning.flashcards.title")} description={t("settings.learning.flashcards.description")}>
              <ChoiceList
                {...rowText("learning", "srs_new_per_day")}
                options={NEW_WORDS.map((value) => ({
                  value,
                  label: t(`settings.learning.rows.srs_new_per_day.options.${value}`),
                  note: value === 0 ? t("settings.learning.rows.srs_new_per_day.none") : cardsText(target, value),
                }))}
                value={newWords}
                onChange={(v) => setPref("srs_new_per_day", v)}
              />
              <ChoiceList
                {...rowText("learning", "srs_target")}
                options={TARGETS.map((value) => ({
                  value,
                  label: t(`settings.learning.rows.srs_target.options.${value}`),
                  note: newWords === 0 ? t(`settings.learning.rows.srs_target.reviews.${value}`) : cardsText(value, newWords),
                }))}
                value={target}
                onChange={(v) => setPref("srs_target", v)}
              />
              {switchRow("show_pronunciation")}
              {switchRow("show_example_sentences")}
              {switchRow("autoplay_audio")}
            </SettingsGroup>

            <SettingsGroup title={t("settings.learning.practice.title")} description={t("settings.learning.practice.description")}>
              {stepperRow("learning", { key: "quiz_questions", min: 5, max: 50, step: 5 })}
              <SettingsRow
                {...rowText("learning", "quiz_difficulty")}
                control={
                  <Segmented
                    label={t("settings.learning.rows.quiz_difficulty.label")}
                    options={["easy", "mixed", "hard"].map((value) => ({
                      value,
                      label: t(`settings.learning.difficulty.${value}`),
                    }))}
                    value={prefs.quiz_difficulty}
                    onChange={(v) => setPref("quiz_difficulty", v)}
                  />
                }
              />
              {stepperRow("learning", { key: "conjugation_questions", min: 5, max: 50, step: 5 })}
              {stepperRow("learning", { key: "dictation_rounds", min: 1, max: 20, step: 1 })}
            </SettingsGroup>

            <SettingsGroup title={t("settings.learning.coaching.title")} description={t("settings.learning.coaching.description")}>
              {switchRow("coaching_tips")}
              {switchRow("daily_reminder")}
              <SettingsRow
                {...rowText("learning", "correct_chat")}
                htmlFor="pref-correct_chat"
                control={<Switch id="pref-correct_chat" checked={correctChat} onCheckedChange={setCorrectChat} />}
              />
            </SettingsGroup>

            {savePrefsButton}
          </>
        );

      case "games":
        return (
          <>
            {/* With the section's name on a phone; on a wide screen the list
                names the section and the first panel stands level with it,
                so the line is kept for screen readers there. */}
            <p className="m-0 mb-6 ml-1 text-body text-fg lg:sr-only">{t("settings.games.intro")}</p>
            {GAME_GROUPS.map((game) => (
              <SettingsGroup key={game.key} title={t(`settings.games.groups.${game.key}`)}>
                {game.rows.map((row) => stepperRow("games", row))}
              </SettingsGroup>
            ))}
            {savePrefsButton}
          </>
        );

      case "security":
        return (
          <>
            <SettingsGroup title={t("settings.security.passwordTitle")} description={t("settings.security.passwordDescription")}>
              {/* The password change: a small form, a block inside the panel. */}
              <form onSubmit={handlePasswordChange} className="space-y-4 py-4">
                <div>
                  <label htmlFor="password-current" className={BLOCK_LABEL}>{t("settings.security.currentPassword")}</label>
                  <Input
                    id="password-current"
                    type="password"
                    autoComplete="current-password"
                    value={oldPassword}
                    onChange={(e) => setOldPassword(e.target.value)}
                    required
                  />
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label htmlFor="password-new" className={BLOCK_LABEL}>{t("settings.security.newPassword")}</label>
                    <Input
                      id="password-new"
                      type="password"
                      autoComplete="new-password"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      required
                      minLength={8}
                    />
                  </div>
                  <div>
                    <label htmlFor="password-confirm" className={BLOCK_LABEL}>{t("settings.security.confirmPassword")}</label>
                    <Input
                      id="password-confirm"
                      type="password"
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      minLength={8}
                    />
                  </div>
                </div>
                {passwordError && (
                  <p role="alert" className="m-0 flex items-center gap-1.5 text-small text-err">
                    <ErrorIcon mono size={16} />
                    {passwordError}
                  </p>
                )}
                <Button type="submit" disabled={passwordSaving}>
                  {passwordSaving ? t("settings.security.changingPassword") : t("settings.security.changePasswordButton")}
                </Button>
              </form>
            </SettingsGroup>

            <SettingsGroup title={t("settings.security.telegramTitle")} description={t("settings.security.telegramDescription")}>
              <div className="py-4">
                {user?.telegram_id ? (
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="rounded-full bg-ok-bg px-2.5 py-0.5 text-small font-medium text-ok">
                      {t("settings.security.telegramLinked")}
                    </span>
                    <span className="text-small text-fg-2">
                      {t("settings.security.telegramId")} <code className="rounded-sm bg-(--sheet-fill) px-1.5 py-0.5 font-mono text-small">{user.telegram_id}</code>
                    </span>
                  </div>
                ) : (
                  <p className="m-0 text-small text-fg-2">{withCommand(t("settings.security.telegramNotLinked"), "/start")}</p>
                )}
              </div>
            </SettingsGroup>

            <SettingsGroup title={t("settings.security.documentsTitle")} description={t("settings.security.documentsDescription")}>
              <div className="py-4">
                <Button asChild variant="secondary">
                  <Link to="/documents">{t("settings.security.manageDocuments")}</Link>
                </Button>
              </div>
            </SettingsGroup>

            <SettingsGroup title={t("settings.data.title")} description={t("settings.data.description")}>
              <div className="py-4">
                <DownloadData download={download} />
              </div>
            </SettingsGroup>

            <SettingsGroup
              tone="danger"
              title={t("settings.security.dangerZone")}
              description={t("settings.security.dangerZoneDescription")}
            >
              <div className="space-y-4 py-4">
                <p className="m-0 flex items-start gap-2 text-small font-medium text-err">
                  <WarningIcon mono size={18} className="mt-px shrink-0" />
                  {t("settings.security.deleteAccountWarning")}
                </p>
                <DeleteAccount download={download} />
              </div>
            </SettingsGroup>
          </>
        );

      case "memory":
        return <MemoryPanel />;

      case "mode":
        return (
          <>
            <SettingsGroup title={t("settings.mode.title")} description={t("settings.mode.description")}>
              <div className="py-4">
                <ModePicker mode={mode} onSelect={setMode} />
              </div>
            </SettingsGroup>

            <SettingsGroup title={t("settings.mode.currentLevelTitle")} description={t("settings.mode.currentLevelDescription")}>
              <div className="flex flex-col gap-4 py-4 sm:flex-row sm:items-center sm:justify-between">
                <Select
                  value={proficiency}
                  onChange={(e) => setProficiency(e.target.value)}
                  aria-label={t("settings.mode.currentLevelTitle")}
                  wrapperClassName={SETTINGS_FIELD}
                >
                  {[...LEVELS, "unsure"].map((level) => (
                    <option key={level} value={level}>{t(`levels.${level}`)}</option>
                  ))}
                </Select>
                <Button onClick={handleModeSave} disabled={modeSaving} className="self-end sm:self-auto">
                  {modeSaving ? t("common.saving") : t("settings.mode.saveButton")}
                </Button>
              </div>
            </SettingsGroup>
          </>
        );

      default:
        // Profile: the account form (interests a block inside it), then the
        // interface language, which saves at once.
        return (
          <>
            <form onSubmit={handleProfileSave}>
              {/* "Account", so the group does not repeat the section's name. */}
              <SettingsGroup title={t("settings.profile.accountTitle")} description={t("settings.profile.description")}>
                <SettingsRow
                  label={t("settings.profile.username")}
                  htmlFor="profile-username"
                  control={
                    <Input
                      id="profile-username"
                      autoComplete="username"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      className={SETTINGS_FIELD}
                      required
                    />
                  }
                />
                <SettingsRow
                  label={t("settings.profile.email")}
                  htmlFor="profile-email"
                  control={
                    <Input
                      id="profile-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className={SETTINGS_FIELD}
                      required
                    />
                  }
                />
                <SettingsRow
                  label={t("settings.profile.targetLanguage")}
                  htmlFor="profile-target-language"
                  control={
                    <Select
                      id="profile-target-language"
                      value={targetLanguage}
                      onChange={(e) => handleTargetLanguageChange(e.target.value)}
                      wrapperClassName={SETTINGS_FIELD}
                    >
                      <option value="fr">{t("languages.fr")}</option>
                      <option value="en">{t("languages.en")}</option>
                    </Select>
                  }
                />
                <SettingsRow
                  label={t("settings.profile.targetLevel")}
                  htmlFor="profile-target-level"
                  control={
                    <Select
                      id="profile-target-level"
                      value={targetLevel}
                      onChange={(e) => setTargetLevel(e.target.value)}
                      wrapperClassName={SETTINGS_FIELD}
                    >
                      {LEVELS.map((level) => <option key={level} value={level}>{t(`levels.${level}`)}</option>)}
                    </Select>
                  }
                />
                <SettingsRow
                  label={t("settings.profile.dailyGoal")}
                  htmlFor="profile-daily-goal"
                  control={
                    <Input
                      id="profile-daily-goal"
                      type="number"
                      min={5}
                      max={180}
                      value={dailyGoal}
                      onChange={(e) => setDailyGoal(Number(e.target.value))}
                      className="w-full sm:w-32"
                    />
                  }
                />
                {targetLanguage === "fr" && (
                  <SettingsRow
                    label={t("settings.profile.city")}
                    htmlFor="profile-city"
                    hint={
                      <>
                        <span id="profile-city-note" role={cityError ? "alert" : undefined} className={cx("block", cityError && "text-err")}>
                          {cityError || t("settings.profile.cityHint")}
                        </span>
                        {!city.trim() && !cityError && (
                          <span className="mt-0.5 block">{t("settings.sky.addCity")}</span>
                        )}
                      </>
                    }
                    control={
                      <Input
                        id="profile-city"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        aria-invalid={cityError ? true : undefined}
                        aria-describedby="profile-city-note"
                        className={SETTINGS_FIELD}
                      />
                    }
                  />
                )}
                {targetLanguage === "fr" && (
                  <SettingsRow
                    label={t("settings.profile.timezone")}
                    htmlFor="profile-timezone"
                    hint={<span id="profile-timezone-hint">{t("settings.profile.timezoneHint")}</span>}
                    control={
                      <Select
                        id="profile-timezone"
                        value={timezone}
                        onChange={(e) => setTimezone(e.target.value)}
                        aria-describedby="profile-timezone-hint"
                        wrapperClassName={SETTINGS_FIELD}
                      >
                        {timezoneOptions(timezone).map((z) => <option key={z} value={z}>{z}</option>)}
                      </Select>
                    }
                  />
                )}
                {targetLanguage === "fr" && (
                  <SettingsRow
                    label={t("settings.tcf.target")}
                    htmlFor="profile-tcf-target"
                    hint={<span id="profile-tcf-hint">{t("settings.tcf.hint")}</span>}
                    control={
                      <Select
                        id="profile-tcf-target"
                        value={tcfTarget}
                        onChange={(e) => setTcfTarget(e.target.value)}
                        aria-describedby="profile-tcf-hint"
                        wrapperClassName={SETTINGS_FIELD}
                      >
                        <option value="">{t("settings.tcf.none")}</option>
                        {NCLC_TARGETS.map((n) => (
                          <option key={n} value={String(n)}>{t("settings.tcf.option", { nclc: n, band: targetBand(n) })}</option>
                        ))}
                      </Select>
                    }
                  />
                )}
                {targetLanguage === "fr" && (
                  <SettingsRow
                    label={t("settings.tcf.date")}
                    htmlFor="profile-tcf-date"
                    control={
                      <Input
                        id="profile-tcf-date"
                        type="date"
                        value={tcfDate}
                        onChange={(e) => setTcfDate(e.target.value)}
                        className={SETTINGS_FIELD}
                      />
                    }
                  />
                )}
                {user?.target_language === "fr" && (
                  <div className="py-4">
                    <InterestsGroup />
                  </div>
                )}
                <div className="flex justify-end py-4">
                  <Button type="submit" disabled={profileSaving}>
                    {profileSaving ? t("common.saving") : t("settings.profile.saveButton")}
                  </Button>
                </div>
              </SettingsGroup>
            </form>

            <SettingsGroup title={t("settings.language.title")} description={t("settings.language.description")}>
              <SettingsRow
                label={t("common.language")}
                control={
                  <Segmented
                    label={t("settings.language.title")}
                    options={UI_LANGUAGE_OPTIONS}
                    value={uiLanguage}
                    onChange={handleLanguageChange}
                    disabled={uiLanguageSaving}
                  />
                }
              />
            </SettingsGroup>
          </>
        );
    }
  };

  return (
    <>
      <SettingsLayout
        title={t("settings.pageTitle")}
        sections={SECTIONS.map((s) => ({ key: s.key, label: t(s.labelKey) }))}
        current={current}
        basePath="/settings"
      >
        {/* At /settings: the first section on a wide screen, none on a phone. */}
        {renderSection}
      </SettingsLayout>

      <Dialog
        open={Boolean(pendingLanguage)}
        onOpenChange={(open) => { if (!open) cancelLanguageSwitch(); }}
        title={pendingLanguage ? t("settings.profile.switchLanguageConfirmTitle", { language: t(`languages.${pendingLanguage}`) }) : ""}
        description={
          pendingLanguage
            ? t("settings.profile.switchLanguageConfirmBody", {
                currentLanguage: t(`languages.${targetLanguage}`),
                language: t(`languages.${pendingLanguage}`),
              })
            : undefined
        }
        footer={
          <>
            <Button variant="quiet" onClick={cancelLanguageSwitch}>
              {t("settings.profile.switchLanguageConfirmCancel")}
            </Button>
            <Button onClick={confirmLanguageSwitch}>{t("settings.profile.switchLanguageConfirmYes")}</Button>
          </>
        }
      />
    </>
  );
}
