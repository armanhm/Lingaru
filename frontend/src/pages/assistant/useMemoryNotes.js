import { useCallback, useEffect, useState } from "react";
import { getMemoryCount, listMemoryNotes } from "../../api/memory";

/* How many notes the tutor keeps of the learner, and the notes themselves in their popover. */
export default function useMemoryNotes() {
  const [memoryCount, setMemoryCount] = useState(0);
  const [memoryPopoverOpen, setMemoryPopoverOpen] = useState(false);
  const [memoryPopoverNotes, setMemoryPopoverNotes] = useState([]);

  const refreshMemoryCount = useCallback(() => getMemoryCount()
    .then((n) => setMemoryCount(n))
    .catch(() => setMemoryCount(0)), []);

  useEffect(() => { refreshMemoryCount(); }, [refreshMemoryCount]);

  const openMemoryPopover = async () => {
    setMemoryPopoverOpen(true);
    try {
      const res = await listMemoryNotes();
      setMemoryPopoverNotes(res.data || []);
    } catch {
      setMemoryPopoverNotes([]);
    }
  };

  return {
    refreshMemoryCount,
    popover: {
      count: memoryCount,
      open: memoryPopoverOpen,
      notes: memoryPopoverNotes,
      onOpen: openMemoryPopover,
      onClose: () => setMemoryPopoverOpen(false),
    },
  };
}
