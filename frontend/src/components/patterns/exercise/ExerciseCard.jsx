import { cx } from "../../ui";
import { FOCUS_SKIP_TARGET } from "../../shell/surfaceContext";

/*
 * The one glass card of an exercise, at most about 560 px wide, holding the
 * task: a prompt, an answer area, feedback. `labelledBy` is the id of the
 * prompt, which names the card. In focus the skip link leads here (Layout),
 * so the card takes focus from code but is not a tab stop. One per page.
 * Other props (a ref, pointer handlers, a style) go to the card, so a page
 * can let the card be dragged, as Flashcards does.
 */
export function ExerciseCard({ children, labelledBy, className, ref, ...rest }) {
  return (
    <section
      ref={ref}
      id={FOCUS_SKIP_TARGET}
      tabIndex={-1}
      aria-labelledby={labelledBy}
      className={cx(
        "glass relative mx-auto w-full max-w-[560px] rounded-panel px-5 py-8 text-center sm:px-9 sm:py-11",
        "focus:outline-hidden focus-visible:ring-2 focus-visible:ring-accent",
        className,
      )}
      {...rest}
    >
      {children}
    </section>
  );
}

export default ExerciseCard;
