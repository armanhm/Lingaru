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
 * word for screen readers, never only a colour. `summary` replaces the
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
        <ul aria-label={t("miniGames.results")} className="m-0 flex list-none flex-col gap-2 p-0">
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

// One answer: the verdict, then the French word and the English one.
function WordResult({ result }) {
  const { t } = useTranslation();
  const { item, correct } = result;
  return (
    <div className="flex items-start gap-3">
      <span className={cx("mt-0.5 inline-flex shrink-0", correct ? "text-ok" : "text-fg")}>
        {correct ? <SuccessIcon mono size={18} /> : <CloseIcon mono size={18} />}
        <span className="sr-only">{correct ? t("exercise.feedback.right") : t("exercise.feedback.wrong")}</span>
      </span>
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
      </span>
    </div>
  );
}

export default GameResults;
