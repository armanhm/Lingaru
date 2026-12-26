import { useTranslation } from "react-i18next";
import { cx } from "../ui";
import { CloseIcon, SuccessIcon } from "../icons";
import { ExerciseEnd } from "../patterns/exercise";

/*
 * The end of a mini-game, on ExerciseEnd: how many right of `total` (the
 * round's answers unless the page says otherwise), how many to review,
 * Again (a new round in place, game.again) and the way back to the
 * mini-games. Under the counts: the page's own line (`extra`), the XP the
 * round earned (only when it earned some) and each answer of the round, in
 * a list. Each answer is drawn by `renderResult(result)`, or by default as
 * the French word and its English one, with the verdict as an icon and a
 * word for screen readers, never only a colour. An answer right but for its
 * accents (`accent` in the result) counts as right and is drawn with the
 * amber mark and the words "Mostly right". `summary` replaces the
 * counts, for a game whose result is not a count of right answers.
 *
 * `game` is what useMiniGame returns.
 */
export function GameResults({ game, total, summary, extra, renderResult }) {
  const { t } = useTranslation();
  const count = total ?? game.results.length;
  const xp = game.xp > 0 ? <p className="m-0 text-body font-semibold text-fg">{t("miniGames.xp", { count: game.xp })}</p> : null;
  const list =
    game.results.length > 0 ? (
      <div className="text-left">
        <ul role="list" aria-label={t("miniGames.results")} className="m-0 flex list-none flex-col gap-2 p-0">
          {game.results.map((result, i) => (
            <li key={i} className="text-body">
              {renderResult ? renderResult(result) : <WordResult result={result} />}
            </li>
          ))}
        </ul>
      </div>
    ) : null;
  const more = extra || xp || list ? (
    <div className="flex flex-col gap-4">
      {extra}
      {xp}
      {list}
    </div>
  ) : null;

  return (
    <ExerciseEnd
      right={game.right}
      total={count}
      review={Math.max(0, count - game.right)}
      onAgain={game.again}
      backTo="/mini-games"
      backLabel={t("miniGames.back")}
      summary={summary}
    >
      {more}
    </ExerciseEnd>
  );
}

// The verdict of one answer in an end list: an icon and a word for screen
// readers. Right is the success colour, wrong the ink. Mostly right (right
// but for its accents, `mostly`) is right's icon in amber (the warning
// colour); its word is shown by the row (MostlyRight), so it is not said
// twice.
export function ResultMark({ correct, mostly = false }) {
  const { t } = useTranslation();
  const almost = correct && mostly;
  let tone = correct ? "text-ok" : "text-fg";
  if (almost) tone = "text-warn";
  return (
    <span data-result={almost ? "mostly" : correct ? "right" : "wrong"} className={cx("mt-0.5 inline-flex shrink-0", tone)}>
      {correct ? <SuccessIcon mono size={18} /> : <CloseIcon mono size={18} />}
      {!almost && (
        <span className="sr-only">{correct ? t("exercise.feedback.right") : t("exercise.feedback.wrong")}</span>
      )}
    </span>
  );
}

// "Mostly right", in words under a row whose mark is amber.
export function MostlyRight() {
  const { t } = useTranslation();
  return <span className="mt-0.5 block text-small font-semibold text-warn">{t("exercise.feedback.mostly")}</span>;
}

// One answer: the verdict, then the French word and the English one.
function WordResult({ result }) {
  const { item, correct, accent } = result;
  return (
    <div className="flex items-start gap-3">
      <ResultMark correct={correct} mostly={accent} />
      <span className="min-w-0 break-words">
        <span lang="fr" className="font-semibold text-fg">
          {item?.french}
        </span>
        {item?.english && (
          <>
            {" "}
            <span className="text-fg-2">{item.english}</span>
          </>
        )}
        {correct && accent && <MostlyRight />}
      </span>
    </div>
  );
}

export default GameResults;
