import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { addNoteToSrs, generateNoteQuiz } from "../../api/notes";
import { useToast } from "../../contexts/ToastContext";
import { SpinnerIcon } from "../icons";
import { cx } from "../ui";
import { READING_TOOL } from "../patterns/reading";

// A running action: the pill keeps its look and its focus (aria-disabled,
// not disabled), with a turning spinner; its handler sends nothing more.
const BUSY = "aria-disabled:cursor-progress";

function Spinner() {
  return <SpinnerIcon mono size={16} className="animate-spin motion-reduce:animate-none" />;
}

/*
 * The actions under an Our notes page, as round reading tools: add the
 * note's words to the flashcards, or make a practice quiz from them. A
 * failure is one line in the error colour under the row, announced.
 */
export default function NoteActions({ noteId }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { showToast } = useToast();
  const [addingSrs, setAddingSrs] = useState(false);
  const [generatingQuiz, setGeneratingQuiz] = useState(false);
  const [error, setError] = useState(null);

  async function handleAddToSrs() {
    if (addingSrs) return;
    setError(null);
    setAddingSrs(true);
    try {
      const res = await addNoteToSrs(noteId);
      const created = res.data?.created ?? 0;
      const existing = res.data?.existing ?? 0;
      if (created === 0 && existing > 0) {
        showToast(t("ourNotes.actions.allAlreadyInSrs"), "info");
      } else {
        showToast(t("ourNotes.actions.addedToSrs", { count: created }), "success");
      }
    } catch {
      setError(t("ourNotes.actions.srsError"));
    } finally {
      setAddingSrs(false);
    }
  }

  async function handleGenerateQuiz() {
    if (generatingQuiz) return;
    setError(null);
    setGeneratingQuiz(true);
    try {
      const res = await generateNoteQuiz(noteId);
      const lessonId = res.data?.lesson_id;
      if (lessonId) {
        navigate(`/practice/quiz/${lessonId}`);
      } else {
        setError(t("ourNotes.actions.quizError"));
      }
    } catch {
      setError(t("ourNotes.actions.quizError"));
    } finally {
      setGeneratingQuiz(false);
    }
  }

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleAddToSrs}
          aria-disabled={addingSrs || undefined}
          className={cx(READING_TOOL, BUSY)}
        >
          {addingSrs ? (
            <>
              <Spinner />
              {t("ourNotes.actions.addingToSrs")}
            </>
          ) : (
            t("ourNotes.actions.addToSrs")
          )}
        </button>
        <button
          type="button"
          onClick={handleGenerateQuiz}
          aria-disabled={generatingQuiz || undefined}
          className={cx(READING_TOOL, BUSY)}
        >
          {generatingQuiz ? (
            <>
              <Spinner />
              {t("ourNotes.actions.generatingQuiz")}
            </>
          ) : (
            t("ourNotes.actions.generateQuiz")
          )}
        </button>
      </div>
      {error && (
        <p role="alert" className="m-0 mt-3 text-small text-err">
          {error}
        </p>
      )}
    </div>
  );
}
