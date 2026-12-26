import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import {
  createMyNote,
  deleteMyNote,
  getMyNote,
  runMyNoteAIAction,
  updateMyNote,
} from "../api/myNotes";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../contexts/ToastContext";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { createSaveQueue } from "../lib/saveQueue";
import { formatRelative } from "../lib/relativeTime";
import {
  Button,
  Dialog,
  GLASS_FOCUS,
  Input,
  ReadingMarkdown,
  Select,
  Switch,
  Textarea,
  cx,
} from "../components/ui";
import { ChevronDownIcon, CloseIcon, PlusIcon, SpinnerIcon } from "../components/icons";
import { PageState } from "../components/patterns";
import { LIBRARY_SKY_LINK } from "../components/patterns/library";
import {
  SETTINGS_FIELD,
  SETTINGS_PAGE,
  Segmented,
  SettingsGroup,
  SettingsRow,
} from "../components/patterns/settings";
import AIResultModal from "../components/notes/AIResultModal";
import { serverText } from "../lib/serverText";

/*
 * The note editor, at /my-notes/new and /my-notes/:id, on the sky in the
 * Settings pattern: a header (Back, the page title, the save status and
 * Save), then the groups as glass panels: Details (title, kind, tags,
 * favourite, sharing), Note (the markdown editor and its preview) and, for a
 * saved note, Delete. Every edit autosaves after a pause; leaving a field,
 * Back, an AI action and leaving the page save at once. The dialogs render
 * after the groups, outside every glass panel.
 */

// A label above a field inside a block (the title, the tags).
const BLOCK_LABEL = "mb-1.5 block text-small font-medium text-fg";

const TOOL = cx(
  "inline-flex size-9 shrink-0 items-center justify-center rounded-md text-small font-semibold text-fg",
  "transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-(--control-hover)",
  GLASS_FOCUS,
);

const CHIP = "inline-flex max-w-full items-center gap-1 rounded-full border border-line py-0.5 text-small text-fg [overflow-wrap:anywhere]";

const AI_ACTIONS = {
  transform: [
    { key: "summarize" },
    { key: "enhance_format" },
    { key: "fix_grammar" },
  ],
  generate: [
    { key: "more_examples" },
    { key: "ice_breakers" },
    { key: "practice_questions" },
    { key: "suggest_tags" },
  ],
};

const ACTION_DESCRIPTION_KEY = {
  summarize: "summarizeDescription",
  enhance_format: "enhanceFormatDescription",
  fix_grammar: "fixGrammarDescription",
  more_examples: "moreExamplesDescription",
  ice_breakers: "iceBreakersDescription",
  practice_questions: "practiceQuestionsDescription",
  suggest_tags: "suggestTagsDescription",
};

// What each toolbar button makes of the selection (`before` is the text ahead of it).
const wrap = (marker, placeholder) => (sel) => {
  const body = sel || placeholder;
  const text = `${marker}${body}${marker}`;
  return {
    text,
    selStart: marker.length,
    selEnd: marker.length + body.length,
  };
};

const headingAt = (level, placeholder) => (sel, before) => {
  const prefix = "#".repeat(level) + " ";
  const needsNewline = before && !before.endsWith("\n");
  const body = sel || placeholder;
  const text = (needsNewline ? "\n" : "") + prefix + body;
  return {
    text,
    selStart: text.length - body.length,
    selEnd: text.length,
  };
};

const list = (ordered, placeholder) => (sel, before) => {
  const lines = (sel || placeholder).split("\n");
  const prefixed = lines
    .map((l, i) => (ordered ? `${i + 1}. ${l}` : `- ${l}`))
    .join("\n");
  const needsNewline = before && !before.endsWith("\n");
  const text = (needsNewline ? "\n" : "") + prefixed;
  return { text, selStart: text.length - prefixed.length, selEnd: text.length };
};

const link = (placeholder) => (sel) => {
  const label = sel || placeholder;
  const text = `[${label}](url)`;
  return { text, selStart: text.length - 4, selEnd: text.length - 1 };
};

const quote = (placeholder) => (sel, before) => {
  const lines = (sel || placeholder).split("\n");
  const prefixed = lines.map((l) => `> ${l}`).join("\n");
  const needsNewline = before && !before.endsWith("\n");
  const text = (needsNewline ? "\n" : "") + prefixed;
  return { text, selStart: text.length - prefixed.length, selEnd: text.length };
};

function MarkdownToolbar({ textareaRef, value, setValue, noteId, onAIResult, onAIError, onBeforeAI }) {
  const { t } = useTranslation();
  const [aiOpen, setAiOpen] = useState(false);
  const [aiLoadingAction, setAiLoadingAction] = useState(null);
  const aiButtonRef = useRef(null);
  const aiMenuRef = useRef(null);

  // The menu and its items go away; a focus in it goes to the menu's button.
  const leaveAiMenu = () => {
    if (aiMenuRef.current?.contains(document.activeElement)) aiButtonRef.current?.focus();
  };

  useEffect(() => {
    if (!aiOpen) return undefined;
    const onDocDown = (e) => {
      if (
        aiMenuRef.current &&
        !aiMenuRef.current.contains(e.target) &&
        aiButtonRef.current &&
        !aiButtonRef.current.contains(e.target)
      ) {
        setAiOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      leaveAiMenu();
      setAiOpen(false);
    };
    document.addEventListener("mousedown", onDocDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [aiOpen]);

  const aiDisabled = !noteId;

  const runAction = async (actionKey) => {
    if (aiDisabled || aiLoadingAction) return;
    leaveAiMenu();
    setAiLoadingAction(actionKey);
    try {
      // The server runs the action on its stored copy, so persist local edits first.
      // A failed flush already toasted its own error, so just stop here.
      if (onBeforeAI && !(await onBeforeAI())) return;
      const res = await runMyNoteAIAction(noteId, actionKey);
      onAIResult?.(actionKey, res.data || {});
      setAiOpen(false);
    } catch {
      onAIError?.();
    } finally {
      setAiLoadingAction(null);
    }
  };

  const apply = (transform) => {
    const ta = textareaRef.current;
    if (!ta) return;
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const before = value.slice(0, start);
    const selected = value.slice(start, end);
    const after = value.slice(end);
    const { text, selStart, selEnd } = transform(selected, before, after);
    setValue(before + text + after);
    // Restore selection on the next frame after React renders.
    requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(before.length + selStart, before.length + selEnd);
    });
  };

  return (
    <div className="mb-2 flex flex-wrap items-center gap-1">
      <ToolbarButton onClick={() => apply(wrap("**", t("myNotes.sample.bold")))} title={t("myNotes.toolbar.bold")} keys="Meta+B Control+B">
        <span className="font-extrabold">B</span>
      </ToolbarButton>
      <ToolbarButton onClick={() => apply(wrap("*", t("myNotes.sample.italic")))} title={t("myNotes.toolbar.italic")} keys="Meta+I Control+I">
        <em className="font-serif">I</em>
      </ToolbarButton>
      <ToolbarButton onClick={() => apply(wrap("~~", t("myNotes.sample.strike")))} title={t("myNotes.toolbar.strike")}>
        <span className="line-through">S</span>
      </ToolbarButton>
      <span aria-hidden="true" className="mx-1 h-5 w-px bg-line" />
      <ToolbarButton onClick={() => apply(headingAt(1, t("myNotes.sample.heading", { level: 1 })))} title={t("myNotes.toolbar.h1")}>H1</ToolbarButton>
      <ToolbarButton onClick={() => apply(headingAt(2, t("myNotes.sample.heading", { level: 2 })))} title={t("myNotes.toolbar.h2")}>H2</ToolbarButton>
      <ToolbarButton onClick={() => apply(headingAt(3, t("myNotes.sample.heading", { level: 3 })))} title={t("myNotes.toolbar.h3")}>H3</ToolbarButton>
      <span aria-hidden="true" className="mx-1 h-5 w-px bg-line" />
      <ToolbarButton onClick={() => apply(list(false, t("myNotes.sample.item")))} title={t("myNotes.toolbar.bullets")}>•</ToolbarButton>
      <ToolbarButton onClick={() => apply(list(true, t("myNotes.sample.item")))} title={t("myNotes.toolbar.numbered")}>1.</ToolbarButton>
      <ToolbarButton onClick={() => apply(quote(t("myNotes.sample.quote")))} title={t("myNotes.toolbar.quote")}>{">"}</ToolbarButton>
      <ToolbarButton onClick={() => apply(link(t("myNotes.sample.link")))} title={t("myNotes.toolbar.link")}>URL</ToolbarButton>

      <div className="relative ml-auto">
        <button
          ref={aiButtonRef}
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setAiOpen((v) => !v)}
          disabled={aiDisabled}
          title={aiDisabled ? t("myNotes.ai.aiActionRequiresSave") : t("myNotes.ai.aiButton")}
          aria-label={t("myNotes.ai.aiButton")}
          aria-expanded={aiOpen}
          aria-haspopup="menu"
          className={cx(
            "inline-flex min-h-9 items-center gap-1 rounded-md px-2.5 text-small font-semibold text-fg",
            "transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-(--control-hover)",
            "disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent",
            GLASS_FOCUS,
          )}
        >
          {t("myNotes.ai.aiButton")}
          <ChevronDownIcon mono size={14} />
        </button>

        {aiOpen && !aiDisabled && (
          // On the frosted sheet, as the other menus: the bare sheet fill let
          // the note's text show through. At most as wide as the panel's inside.
          <div
            ref={aiMenuRef}
            role="menu"
            className="glass-sheet absolute right-0 top-full z-30 mt-1 w-72 max-w-[calc(100vw-4rem)] rounded-xl py-2"
          >
            {(["transform", "generate"]).map((category, ci) => (
              <div key={category} className={ci > 0 ? "mt-1 border-t border-line pt-1" : ""}>
                <p className="m-0 px-3 pb-0.5 pt-1 text-small font-semibold text-fg-2">
                  {t(`myNotes.ai.category${category[0].toUpperCase()}${category.slice(1)}`)}
                </p>
                {AI_ACTIONS[category].map((item) => {
                  const isLoading = aiLoadingAction === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      role="menuitem"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => runAction(item.key)}
                      disabled={!!aiLoadingAction}
                      className={cx(
                        "flex w-full items-start gap-2.5 px-3 py-2 text-left",
                        "transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-(--glass-fill)",
                        "disabled:cursor-wait disabled:opacity-60",
                        "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-small font-medium text-fg">
                          {t(`myNotes.ai.actions.${item.key}`)}
                        </span>
                        <span className="block text-small text-fg-2">
                          {t(`myNotes.ai.${ACTION_DESCRIPTION_KEY[item.key]}`)}
                        </span>
                      </span>
                      {isLoading && (
                        <SpinnerIcon mono size={14} className="mt-1 animate-spin text-fg-2 motion-reduce:animate-none" />
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

// One button of the markdown toolbar: 36 px, named by its title. A mouse
// press keeps the focus (and the selection) in the note.
function ToolbarButton({ onClick, title, keys, children }) {
  return (
    <button
      type="button"
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      title={title}
      aria-label={title}
      aria-keyshortcuts={keys}
      className={TOOL}
    >
      {children}
    </button>
  );
}

const KINDS = [
  { value: "grammar" },
  { value: "dialog" },
  { value: "vocabulary" },
  { value: "listening" },
  { value: "writing" },
  { value: "reading" },
  { value: "freeform" },
];

// The fields a save sends, as one comparable value.
function fieldsKey({ title, kind, body, tags, isFavorite, isPublic, language }) {
  return JSON.stringify([title, kind, body, tags, isFavorite, isPublic, language]);
}

function normalizeTags(arr) {
  const seen = new Set();
  const out = [];
  for (const raw of arr) {
    const v = String(raw).trim().toLowerCase();
    if (v && !seen.has(v)) {
      seen.add(v);
      out.push(v);
    }
  }
  return out;
}

function MyNotesEditor({ onCreated }) {
  const { id: paramId } = useParams();
  const navigate = useNavigate();
  const navigateRef = useRef(navigate);
  useEffect(() => { navigateRef.current = navigate; }, [navigate]);
  const { user } = useAuth();
  const { t, i18n } = useTranslation();
  const { showToast } = useToast();

  const [noteId, setNoteId] = useState(paramId || null);
  const [title, setTitle] = useState("");
  const [kind, setKind] = useState("freeform");
  const [body, setBody] = useState("");
  const [tags, setTags] = useState([]);
  const [tagInput, setTagInput] = useState("");
  const [isFavorite, setIsFavorite] = useState(false);
  const [isPublic, setIsPublic] = useState(false);
  const [language, setLanguage] = useState(user?.target_language || "fr");
  const [updatedAt, setUpdatedAt] = useState(null);

  const [loading, setLoading] = useState(!!paramId);
  const [loadError, setLoadError] = useState(false);
  // Bumped by Retry after a failed load, to ask again.
  const [loadAttempt, setLoadAttempt] = useState(0);
  const titleRef = useRef(null);
  const loadMessageRef = useRef(null);
  const [saveState, setSaveState] = useState("idle"); // idle | saving | saved | error
  const [mobilePreview, setMobilePreview] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Resizable split between editor and preview (desktop only).
  // Persists to localStorage so it sticks across reloads.
  const [splitPct, setSplitPct] = useState(() => {
    try {
      const saved = parseFloat(localStorage.getItem("myNotes:splitPct") || "");
      return Number.isFinite(saved) && saved >= 25 && saved <= 75 ? saved : 50;
    } catch {
      return 50;
    }
  });
  const splitContainerRef = useRef(null);
  const draggingSplitRef = useRef(false);

  useEffect(() => {
    const onMove = (e) => {
      if (!draggingSplitRef.current || !splitContainerRef.current) return;
      const rect = splitContainerRef.current.getBoundingClientRect();
      const pct = ((e.clientX - rect.left) / rect.width) * 100;
      const clamped = Math.max(25, Math.min(75, pct));
      setSplitPct(clamped);
    };
    const onUp = () => {
      if (!draggingSplitRef.current) return;
      draggingSplitRef.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("myNotes:splitPct", String(splitPct));
    } catch {
      // Storage may be unavailable (Safari private mode, quota, blocked).
    }
  }, [splitPct]);

  const onSplitGrabberDown = (e) => {
    e.preventDefault();
    draggingSplitRef.current = true;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  };
  const [aiModalState, setAIModalState] = useState(null);
  const [suggestedTags, setSuggestedTags] = useState([]);

  const saveTimerRef = useRef(null);
  const latestDraftRef = useRef({ payload: null, hasContent: false });
  const createdIdRef = useRef(null);
  const queueRef = useRef(null);
  const noteIdRef = useRef(noteId);
  const bodyRef = useRef(null);
  const isMountedRef = useRef(true);
  // The fields as the server last had them (loaded or saved): the autosave
  // skips a render whose fields equal them, so opening a note sends nothing.
  const savedKeyRef = useRef(null);
  // Set once the note is deleted: leaving the page then saves nothing.
  const deletedRef = useRef(false);
  useEffect(() => { noteIdRef.current = noteId; }, [noteId]);

  useEffect(() => {
    if (!paramId) return;
    // The route changed because we just created this note: local state is
    // already current, refetching would flash the skeleton and drop edits.
    if (paramId === createdIdRef.current) {
      createdIdRef.current = null;
      return;
    }
    getMyNote(paramId)
      .then((res) => {
        const n = res.data;
        savedKeyRef.current = fieldsKey({
          title: n.title || "",
          kind: n.kind || "freeform",
          body: n.body_markdown || "",
          tags: n.tags || [],
          isFavorite: !!n.is_favorite,
          isPublic: !!n.is_public,
          language: n.language || language,
        });
        setNoteId(n.id);
        setTitle(n.title || "");
        setKind(n.kind || "freeform");
        setBody(n.body_markdown || "");
        setTags(n.tags || []);
        setIsFavorite(!!n.is_favorite);
        setIsPublic(!!n.is_public);
        if (n.language) setLanguage(n.language);
        setUpdatedAt(n.updated_at);
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false));
    // `language` is only the fallback for a note without one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paramId, loadAttempt]);

  const markRetry = useRetryFocus({
    failed: loadError,
    ready: !loading && !loadError,
    titleRef,
    messageRef: loadMessageRef,
  });

  const retryLoad = () => {
    markRetry();
    setLoading(true);
    setLoadError(false);
    setLoadAttempt((a) => a + 1);
  };

  const currentKey = fieldsKey({ title, kind, body, tags, isFavorite, isPublic, language });

  const hasContent = useMemo(
    () => Boolean(title.trim() || body.trim() || tags.length > 0),
    [title, body, tags],
  );

  const buildPayload = useCallback(() => ({
    // The backend requires a non-empty title. If the user hasn't filled
    // one in yet, fall back to a placeholder so autosave can still
    // persist their body / tags. They can edit it later.
    title: title.trim() || t("myNotes.untitled"),
    kind,
    body_markdown: body,
    tags: normalizeTags(tags),
    language,
    is_favorite: isFavorite,
    is_public: isPublic,
  }), [title, kind, body, tags, language, isFavorite, isPublic, t]);

  // Keep the freshest draft in a ref so the save queue never sends a stale
  // closure's payload.
  useEffect(() => {
    latestDraftRef.current = { payload: buildPayload(), hasContent, key: currentKey };
  }, [buildPayload, hasContent, currentKey]);

  const getQueue = useCallback(() => {
    queueRef.current ??= createSaveQueue({
      getPayload: () => {
        const { payload, hasContent: draftHasContent } = latestDraftRef.current;
        return noteIdRef.current || draftHasContent ? payload : null;
      },
      save: async (payload) => {
        // The draft this payload was built from (getPayload ran just before).
        const { key } = latestDraftRef.current;
        const currentId = noteIdRef.current;
        let res;
        if (currentId) {
          res = await updateMyNote(currentId, payload);
        } else {
          res = await createMyNote(payload);
          if (res.data?.id) {
            noteIdRef.current = res.data.id;
            createdIdRef.current = String(res.data.id);
            // Only a mounted editor moves to the new address. One that has
            // closed must not mark the id, or opening that note later would
            // keep whichever editor is open then, with its state.
            if (isMountedRef.current) {
              onCreated?.(res.data.id);
              setNoteId(res.data.id);
              navigateRef.current(`/my-notes/${res.data.id}`, { replace: true });
            }
          }
        }
        savedKeyRef.current = key;
        if (res.data?.updated_at && isMountedRef.current) setUpdatedAt(res.data.updated_at);
      },
      onStatus: (status) => {
        if (isMountedRef.current) setSaveState(status);
      },
    });
    return queueRef.current;
  }, [onCreated]);

  const performSave = useCallback(async () => {
    const result = await getQueue().flush();
    if (!result.ok) {
      const err = result.error;
      // DRF returns either a single `detail` string or per-field error
      // arrays (e.g. {title: ["This field is required."]}).
      const data = err?.response?.data;
      const detail =
        [data?.detail, data?.title, data?.tags, data?.body_markdown, err?.message].map(serverText).find(Boolean) ||
        t("myNotes.edit.saveError");
      if (isMountedRef.current) showToast(detail, "error");
    }
    return result;
  }, [showToast, getQueue, t]);

  const flushPendingSave = useCallback(async () => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const result = await performSave();
    return result.ok;
  }, [performSave]);

  const scheduleAutosave = useCallback(() => {
    getQueue().markDirty();
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      performSave();
    }, 1200);
  }, [performSave, getQueue]);

  // Best-effort flush on unmount. If the user navigates away while a
  // pending debounce is queued, fire the save now so typing doesn't
  // silently vanish. Refs avoid stale closures.
  const performSaveRef = useRef(performSave);
  useEffect(() => { performSaveRef.current = performSave; }, [performSave]);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (getQueue().isDirty() && !deletedRef.current) {
        performSaveRef.current();
      }
    };
  }, [getQueue]);

  useEffect(() => {
    if (loading) return;
    // Equal to the server's and nothing in flight or waiting: nothing to send.
    // (While a save is under way the server may not hold these fields yet.)
    if (currentKey === savedKeyRef.current && !getQueue().isDirty()) return;
    scheduleAutosave();
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [title, kind, body, tags, isFavorite, isPublic, language]);

  const handleBlur = () => {
    if (getQueue().isDirty()) {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
      performSave();
    }
  };

  const saving = saveState === "saving";

  const handleManualSave = async () => {
    if (saving) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    const result = await performSave();
    if (result.ok) showToast(t("myNotes.saved"), "success");
  };

  const handleAddTag = (raw) => {
    const v = raw.trim().toLowerCase();
    if (!v) return;
    setTags((prev) => (prev.includes(v) ? prev : [...prev, v]));
    setTagInput("");
  };

  const handleTagKeyDown = (e) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      handleAddTag(tagInput);
    } else if (e.key === "Backspace" && !tagInput && tags.length > 0) {
      setTags(tags.slice(0, -1));
    }
  };

  const removeTag = (tg) => setTags((prev) => prev.filter((t) => t !== tg));

  const handleAIResult = useCallback((action, payload) => {
    if (action === "suggest_tags") {
      const incoming = Array.isArray(payload?.tags) ? payload.tags : [];
      setSuggestedTags((prev) => {
        const seen = new Set([...prev, ...tags]);
        const merged = [...prev];
        for (const tg of incoming) {
          if (!seen.has(tg)) {
            seen.add(tg);
            merged.push(tg);
          }
        }
        return merged;
      });
      return;
    }
    setAIModalState({ action, original: body, result: payload?.result || "" });
  }, [body, tags]);

  const handleAIError = useCallback(() => {
    showToast(t("myNotes.ai.errors.aiFailed"), "error");
  }, [showToast, t]);

  const acceptSuggestedTag = (tg) => {
    setSuggestedTags((prev) => prev.filter((x) => x !== tg));
    setTags((prev) => (prev.includes(tg) ? prev : [...prev, tg]));
  };

  const dismissAllSuggestedTags = () => setSuggestedTags([]);

  const closeAIModal = () => setAIModalState(null);

  const handleAIReplace = () => {
    if (!aiModalState) return;
    setBody(aiModalState.result);
    setAIModalState(null);
  };

  const handleAIInsertBelow = () => {
    if (!aiModalState) return;
    setBody((prev) => (prev ? `${prev}\n\n${aiModalState.result}` : aiModalState.result));
    setAIModalState(null);
  };

  const handleDelete = async () => {
    if (!noteId || deleting) return;
    setDeleting(true);
    // A pending save goes first, so none reaches the note once it is gone.
    await flushPendingSave();
    try {
      await deleteMyNote(noteId);
      deletedRef.current = true;
      showToast(t("myNotes.edit.deleted"), "success");
      navigate("/my-notes");
    } catch {
      if (isMountedRef.current) setDeleting(false);
      showToast(t("myNotes.edit.deleteError"), "error");
    }
  };

  const handleCopyShareLink = async () => {
    if (!noteId) return;
    const url = `${window.location.origin}/my-notes/public/${noteId}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast(t("myNotes.edit.copyError"), "error");
    }
  };

  const heading = (
    <h1 ref={titleRef} tabIndex={-1} className="m-0 min-w-0 text-h1 text-fg focus:outline-hidden">
      {noteId ? t("myNotes.edit.title") : t("myNotes.edit.newTitle")}
    </h1>
  );

  if (loading || loadError) {
    return (
      <div className={SETTINGS_PAGE}>
        <header className="mb-6">{heading}</header>
        {loading ? (
          <PageState kind="loading" message={t("myNotes.edit.loading")} />
        ) : (
          <>
            <PageState kind="error" message={t("myNotes.loadError")} onRetry={retryLoad} messageRef={loadMessageRef} />
            <p className="m-0 mt-4">
              <Link to="/my-notes" className={LIBRARY_SKY_LINK}>
                {t("ourNotes.detail.backToList")}
              </Link>
            </p>
          </>
        )}
      </div>
    );
  }

  const saveStatusLabel =
    saveState === "saving" ? t("myNotes.saving")
    : saveState === "saved" && updatedAt ? t("myNotes.savedRelative", { time: formatRelative(updatedAt, i18n.language) })
    : saveState === "saved" ? t("myNotes.saved")
    : saveState === "error" ? t("myNotes.edit.saveError")
    : "";

  return (
    <div className={SETTINGS_PAGE}>
      <header className="mb-6">
        <button
          type="button"
          onClick={async () => {
            if (saveTimerRef.current) {
              clearTimeout(saveTimerRef.current);
              saveTimerRef.current = null;
            }
            if (getQueue().isDirty()) {
              await performSave();
            }
            navigate("/my-notes");
          }}
          className={cx(
            "-ml-1 mb-1 inline-flex min-h-11 items-center gap-1 rounded-full pr-3 text-body font-medium text-fg",
            GLASS_FOCUS,
          )}
        >
          <ChevronDownIcon mono size={18} className="rotate-90" />
          {t("ourNotes.detail.backToList")}
        </button>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
          {heading}
          <div className="flex items-center gap-3">
            {/* Saving and Saved are shown, not announced; only a failed
                save is, through the alert kept ready inside the line. With
                nothing to say the line takes no room. */}
            <p className={cx("m-0 text-small text-fg", !saveStatusLabel && "sr-only")}>
              {saveState !== "error" && saveStatusLabel}
              <span role="alert">{saveState === "error" ? saveStatusLabel : ""}</span>
            </p>
            {/* aria-disabled, not disabled: the button keeps the focus while saving. */}
            <Button onClick={handleManualSave} aria-disabled={saving ? "true" : undefined}>
              {saving ? t("myNotes.saving") : t("myNotes.save")}
            </Button>
          </div>
        </div>
      </header>

      <SettingsGroup level={2} title={t("myNotes.edit.details")}>
        <div className="py-4">
          <label htmlFor="note-title" className={BLOCK_LABEL}>
            {t("myNotes.edit.titleLabel")}
          </label>
          <Input
            id="note-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={handleBlur}
            placeholder={t("myNotes.untitled")}
          />
        </div>

        <SettingsRow
          label={t("myNotes.kindLabel")}
          htmlFor="note-kind"
          control={
            <Select
              id="note-kind"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
              onBlur={handleBlur}
              wrapperClassName={SETTINGS_FIELD}
            >
              {KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {t(`myNotes.kinds.${k.value}`)}
                </option>
              ))}
            </Select>
          }
        />

        <div className="py-4">
          <label htmlFor="note-tags" className={BLOCK_LABEL}>
            {t("myNotes.tagsLabel")}
          </label>
          {tags.length > 0 && (
            <ul role="list" className="m-0 mb-2 flex list-none flex-wrap gap-1.5 p-0">
              {tags.map((tg) => (
                <li key={tg} className={cx(CHIP, "pl-2.5 pr-1")}>
                  #{tg}
                  <button
                    type="button"
                    onClick={() => removeTag(tg)}
                    aria-label={t("myNotes.edit.removeTag", { tag: tg })}
                    className={cx(
                      "relative inline-flex size-6 shrink-0 items-center justify-center rounded-full text-fg-2",
                      "after:absolute after:-inset-2.5 after:content-['']",
                      "transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-(--control-hover) hover:text-fg",
                      GLASS_FOCUS,
                    )}
                  >
                    <CloseIcon mono size={14} />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Input
            id="note-tags"
            value={tagInput}
            onChange={(e) => setTagInput(e.target.value)}
            onKeyDown={handleTagKeyDown}
            onBlur={(e) => {
              handleAddTag(e.target.value);
              handleBlur();
            }}
            placeholder={t("myNotes.addTag")}
          />
          {suggestedTags.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-small font-medium text-fg-2">
                {t("myNotes.ai.suggestedTagsLabel")}
              </span>
              {suggestedTags.map((tg) => (
                <button
                  key={tg}
                  type="button"
                  onClick={() => acceptSuggestedTag(tg)}
                  className={cx(
                    CHIP,
                    "min-h-9 px-2.5 transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-(--control-hover)",
                    GLASS_FOCUS,
                  )}
                >
                  <PlusIcon mono size={14} />#{tg}
                </button>
              ))}
              <button
                type="button"
                onClick={dismissAllSuggestedTags}
                className={cx("ml-1 min-h-9 rounded-sm px-1 text-small text-fg underline underline-offset-2", GLASS_FOCUS)}
              >
                {t("myNotes.ai.dismissAll")}
              </button>
            </div>
          )}
        </div>

        <SettingsRow
          label={t("myNotes.edit.favorite")}
          htmlFor="note-favorite"
          control={<Switch id="note-favorite" checked={isFavorite} onCheckedChange={setIsFavorite} />}
        />

        <SettingsRow
          label={t("myNotes.publicToggle")}
          hint={<span id="note-public-hint">{t("myNotes.publicHint")}</span>}
          htmlFor="note-public"
          control={
            <Switch
              id="note-public"
              checked={isPublic}
              onCheckedChange={setIsPublic}
              aria-describedby="note-public-hint"
            />
          }
        />

        {isPublic && noteId && (
          <div className="py-4">
            <Button variant="secondary" onClick={handleCopyShareLink}>
              {copied ? t("myNotes.copied") : t("myNotes.copyShareLink")}
            </Button>
          </div>
        )}
      </SettingsGroup>

      <SettingsGroup level={2} title={t("myNotes.edit.body")}>
        <div className="space-y-3 py-4">
          <div className="md:hidden">
            <Segmented
              label={t("myNotes.edit.viewLabel")}
              options={[
                { value: "editor", label: t("myNotes.editor") },
                { value: "preview", label: t("myNotes.preview") },
              ]}
              value={mobilePreview ? "preview" : "editor"}
              onChange={(v) => setMobilePreview(v === "preview")}
            />
          </div>

          <div
            ref={splitContainerRef}
            className="flex min-h-[440px] flex-col gap-3 md:flex-row md:gap-0"
            style={{ "--split-pct": `${splitPct}%` }}
          >
            <div className={cx(mobilePreview ? "hidden md:flex" : "flex", "w-full flex-col md:w-(--split-pct) md:min-w-0")}>
              <MarkdownToolbar
                textareaRef={bodyRef}
                value={body}
                setValue={setBody}
                noteId={noteId}
                onAIResult={handleAIResult}
                onAIError={handleAIError}
                onBeforeAI={flushPendingSave}
              />
              <Textarea
                ref={bodyRef}
                rows={16}
                aria-label={t("myNotes.edit.bodyLabel")}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                onBlur={handleBlur}
                onKeyDown={(e) => {
                  const meta = e.metaKey || e.ctrlKey;
                  if (!meta) return;
                  const ta = bodyRef.current;
                  if (!ta) return;
                  const wrap = (marker) => {
                    e.preventDefault();
                    const start = ta.selectionStart;
                    const end = ta.selectionEnd;
                    const sel = body.slice(start, end) || (marker === "**" ? "bold" : "italic");
                    const next = body.slice(0, start) + marker + sel + marker + body.slice(end);
                    setBody(next);
                    requestAnimationFrame(() => {
                      ta.focus();
                      ta.setSelectionRange(start + marker.length, start + marker.length + sel.length);
                    });
                  };
                  if (e.key === "b" || e.key === "B") wrap("**");
                  else if (e.key === "i" || e.key === "I") wrap("*");
                }}
                placeholder={t("myNotes.bodyPlaceholder")}
                spellCheck="false"
                className="flex-1 leading-relaxed"
              />
            </div>

            {/* Draggable split handle, desktop only. Min/max clamped to 25%-75% in the move handler. */}
            <div
              onPointerDown={onSplitGrabberDown}
              className="group mx-0.5 hidden w-3 shrink-0 cursor-col-resize items-center justify-center md:flex"
              role="separator"
              aria-orientation="vertical"
            >
              <div className="h-12 w-1 rounded-full bg-line-strong transition-colors duration-150 ease-out group-hover:bg-accent motion-reduce:transition-none" />
            </div>

            <div
              className={cx(
                mobilePreview ? "block" : "hidden md:block",
                "flex-1 overflow-auto break-words rounded-xl bg-(--sheet-fill) p-4 md:min-w-0",
              )}
            >
              {body.trim() ? (
                <ReadingMarkdown demoteHeadings>{body}</ReadingMarkdown>
              ) : (
                <p className="m-0 text-small text-fg-2">{t("myNotes.bodyPlaceholder")}</p>
              )}
            </div>
          </div>
        </div>
      </SettingsGroup>

      {noteId && (
        <SettingsGroup level={2} tone="danger" title={t("myNotes.edit.deleteTitle")} description={t("myNotes.edit.deleteHint")}>
          <div className="py-4">
            <Button variant="danger" onClick={() => setShowDeleteConfirm(true)}>
              {t("myNotes.delete")}
            </Button>
          </div>
        </SettingsGroup>
      )}

      {/* Fixed overlays: after the groups, outside every glass panel. */}
      <Dialog
        open={showDeleteConfirm}
        onOpenChange={setShowDeleteConfirm}
        title={t("myNotes.deleteConfirm")}
        footer={
          <>
            <Button variant="quiet" onClick={() => setShowDeleteConfirm(false)}>
              {t("myNotes.cancel")}
            </Button>
            {/* aria-disabled while deleting: a second click deletes nothing more. */}
            <Button variant="danger" onClick={handleDelete} aria-disabled={deleting ? "true" : undefined}>
              {t("myNotes.delete")}
            </Button>
          </>
        }
      />

      {aiModalState && (
        <AIResultModal
          action={aiModalState.action}
          originalText={aiModalState.original}
          aiText={aiModalState.result}
          onReplace={handleAIReplace}
          onInsertBelow={handleAIInsertBelow}
          onDiscard={closeAIModal}
        />
      )}
    </div>
  );
}

// The two note routes share this element so that creating a note (/new ->
// /:id) keeps the editor mounted. Any other id change (open another note, or
// start a new one) bumps the key so state from the previous note cannot leak.
export default function MyNotesEdit() {
  const { id } = useParams();
  const [createdId, setCreatedId] = useState(null);
  const [route, setRoute] = useState({ id, generation: 0 });
  if (id !== route.id) {
    // Consume the marker so returning to this note later remounts normally.
    const created = id === createdId;
    if (created) setCreatedId(null);
    setRoute({ id, generation: created ? route.generation : route.generation + 1 });
  }
  const handleCreated = useCallback((newId) => setCreatedId(String(newId)), []);
  return <MyNotesEditor key={route.generation} onCreated={handleCreated} />;
}
