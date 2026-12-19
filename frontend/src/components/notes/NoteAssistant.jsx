import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { askNote } from "../../api/notes";
import { SpinnerIcon } from "../icons";
import { Button, ReadingMarkdown, SheetHeading, Textarea } from "../ui";

/*
 * Ask about an Our notes page, at its end: a question field (Cmd or Ctrl
 * Enter sends it, as Ask does), the answer beneath it, and a failure as one
 * line in the error colour, announced. While a question is asked the field
 * is read-only and the button aria-disabled, so neither loses focus.
 */
export default function NoteAssistant({ noteId }) {
  const { t } = useTranslation();
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const textareaRef = useRef(null);
  const headingId = useId();

  async function handleSubmit(e) {
    e?.preventDefault?.();
    const q = question.trim();
    if (!q || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await askNote(noteId, q);
      setAnswer(res.data?.answer || "");
      setQuestion("");
      textareaRef.current?.focus();
    } catch {
      setError(t("ourNotes.assistant.errorToast"));
    } finally {
      setLoading(false);
    }
  }

  function handleKeyDown(e) {
    if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
      e.preventDefault();
      handleSubmit();
    }
  }

  return (
    <section aria-labelledby={headingId}>
      <SheetHeading>
        <span id={headingId}>{t("ourNotes.assistant.title")}</span>
      </SheetHeading>
      <p className="m-0 mb-4 max-w-[70ch] text-small text-fg-2">{t("ourNotes.assistant.subtitle")}</p>

      <form onSubmit={handleSubmit} className="flex flex-col gap-2">
        <Textarea
          ref={textareaRef}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={handleKeyDown}
          rows={3}
          aria-labelledby={headingId}
          placeholder={t("ourNotes.assistant.placeholder")}
          readOnly={loading}
          aria-busy={loading || undefined}
          className="resize-none"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-small text-fg-2">{t("ourNotes.assistant.kbdHint")}</span>
          <Button
            type="submit"
            disabled={!loading && !question.trim()}
            aria-disabled={loading || undefined}
            aria-busy={loading || undefined}
            iconLeft={loading ? <SpinnerIcon mono size={16} className="animate-spin motion-reduce:animate-none" /> : null}
          >
            {loading ? t("ourNotes.assistant.thinking") : t("ourNotes.assistant.askButton")}
          </Button>
        </div>
      </form>

      {error && (
        <p role="alert" className="m-0 mt-4 text-small text-err">
          {error}
        </p>
      )}

      {answer && !error && (
        <div className="mt-5 min-w-0 border-l-2 border-line pl-4">
          <ReadingMarkdown>{answer}</ReadingMarkdown>
        </div>
      )}
    </section>
  );
}
