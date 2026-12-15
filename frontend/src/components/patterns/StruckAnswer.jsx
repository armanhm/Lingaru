import { cx } from "../ui";

/*
 * A wrong answer struck through, the right one beside it: the shape chat's
 * Correction and the Exercise's feedback share. `wrongLabel` and
 * `rightLabel` are said to a screen reader before each (it does not hear the
 * strike or the colour). `lang` is the answers' language, so they are read
 * in it while the labels stay in the interface's. Its size comes from where
 * it sits; err and ok pass on glass and on the sheet, so it needs either.
 */
export function StruckAnswer({ wrong, right, wrongLabel, rightLabel, lang, className }) {
  return (
    <p className={cx("flex flex-wrap items-baseline gap-x-2 gap-y-0.5", className)}>
      <del className="font-medium text-err line-through decoration-2">
        <span className="sr-only">{wrongLabel} </span>
        <span lang={lang}>{wrong}</span>
      </del>
      <ins className="font-semibold text-ok no-underline">
        <span className="sr-only">{rightLabel} </span>
        <span lang={lang}>{right}</span>
      </ins>
    </p>
  );
}

export default StruckAnswer;
