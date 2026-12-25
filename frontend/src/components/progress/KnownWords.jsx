import { Trans, useTranslation } from "react-i18next";
import { cx } from "../ui";
import { YouPanel } from "../you/YouPanel";

const TITLE_ID = "progress-words";
const HARDEST_ID = "progress-words-hardest";

/*
 * How well the learner knows the words they started: four groups as bars on
 * one scale, and the words that are hardest right now. The groups and their
 * limits come from the server (apps/progress/known_words.py); the texts here
 * only say them in words. `words` is its answer, with at least one word.
 */
export default function KnownWords({ words, learnsEnglish, nf }) {
  const { t } = useTranslation();
  const { total, mastered, groups, hardest } = words;
  const most = Math.max(...groups.map((g) => g.count));
  // The room kept at the end of the bars for the longest number and its gap.
  const room = `${nf.format(most).length + 2}ch`;
  const lang = learnsEnglish ? "en" : "fr";
  const meaningLang = learnsEnglish ? "fr" : "en";

  return (
    <YouPanel
      title={t("progress.words.title")}
      titleId={TITLE_ID}
      note={t("progress.words.total", { count: total, n: nf.format(total) })}
      description={
        <span className="text-fg-2">
          {mastered > 0 ? (
            <Trans
              i18nKey="progress.words.mastered"
              count={mastered}
              values={{ n: nf.format(mastered) }}
              components={{ b: <strong className="font-semibold text-fg" /> }}
            />
          ) : (
            t("progress.words.firstDays")
          )}
        </span>
      }
    >
      {/* The name stands beside its bar where the panel has the room (a
          container query, so large text counts too), else above it. */}
      <div className="@container pt-1.5">
        <ul role="list" aria-labelledby={TITLE_ID} className="m-0 grid list-none gap-y-3.5 p-0">
          {groups.map(({ key, count }) => (
            <li
              key={key}
              className="grid min-w-0 items-center gap-x-4 gap-y-1 @min-[36rem]:grid-cols-[17rem_minmax(0,1fr)]"
            >
              <span data-group={key} className="min-w-0 text-fg">
                {t(`progress.words.groups.${key}.name`)}{" "}
                <span className="inline-block text-small text-fg-2">{t(`progress.words.groups.${key}.range`)}</span>
              </span>
              <span className="flex min-w-0 items-center gap-2.5">
                <span
                  aria-hidden="true"
                  data-testid="words-bar"
                  style={count > 0 ? { "--share": count / most, "--room": room } : undefined}
                  className={cx(
                    "h-[1.125rem] shrink-0 bg-accent",
                    count > 0
                      ? "w-[calc((100%-var(--room))*var(--share))] min-w-1 rounded-r-[4px]"
                      : "w-0.5 opacity-35",
                  )}
                />
                <span aria-hidden="true" className="font-semibold text-fg tabular-nums">
                  {nf.format(count)}
                </span>
                <span className="sr-only">{t("progress.words.count", { count, n: nf.format(count) })}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      {hardest.length > 0 && (
        <div className="mt-5">
          <p id={HARDEST_ID} className="m-0 text-small text-fg-2">
            {t("progress.words.hardest")}
          </p>
          <ul
            role="list"
            aria-labelledby={HARDEST_ID}
            className="m-0 mt-2 flex list-none flex-wrap gap-x-7 gap-y-2 p-0"
          >
            {hardest.map(({ id, word, translation }) => (
              <li key={id} className="min-w-0 [overflow-wrap:anywhere]">
                <span lang={lang} className="font-semibold text-fg">
                  {word}
                </span>
                {translation && (
                  <>
                    {" "}
                    <span lang={meaningLang} className="text-fg-2">
                      {translation}
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </YouPanel>
  );
}
