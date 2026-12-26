import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useToast } from "../../contexts/ToastContext";
import {
  listMemoryNotes,
  createMemoryNote,
  updateMemoryNote,
  deleteMemoryNote,
} from "../../api/memory";
import { Button, Checkbox, GLASS_FOCUS, Select, Textarea, cx } from "../../components/ui";
import { SettingsGroup } from "../../components/patterns/settings";
import { PageState } from "../../components/patterns";
import { formatRelative } from "../../lib/relativeTime";
import { PlusIcon } from "../../components/icons";

// Memory: the notes about the learner. Its state is its own: a note being
// written is given up when the learner opens another section.
export default function MemorySection() {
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
                  <ul role="list" className="m-0 list-none space-y-2 p-0">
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
