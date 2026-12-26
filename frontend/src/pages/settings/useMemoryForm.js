import { useState } from "react";

const EMPTY = { content: "", category: "other" };

/**
 * The note being written in Memory, new or stored, and the save that runs. The
 * filter is here too: a removed note being changed is in the list only with it.
 * `version` grows with every change to the notes on the server: the section
 * reads them again, also when it was closed and opened while a save ran.
 */
export function useMemoryForm() {
  const [draft, setDraft] = useState(EMPTY);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [version, setVersion] = useState(0);

  const show = (isNew, id, note) => {
    setAdding(isNew);
    setEditingId(id);
    setDraft(note);
  };

  return {
    draft,
    setDraft,
    adding,
    editingId,
    startAdd: () => show(true, null, EMPTY),
    startEdit: (note) => show(false, note.id, { content: note.content, category: note.category }),
    close: () => show(false, null, EMPTY),
    saving,
    setSaving,
    includeInactive,
    setIncludeInactive,
    version,
    notesChanged: () => setVersion((v) => v + 1),
  };
}
