import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getMistakesByPoint } from "../../api/core";
import { useRetryFocus } from "../../hooks/useRetryFocus";
import { Button, cx } from "../ui";
import { YOU_PANEL } from "../you/styles";

const DAYS = 30;

/** The learner's recent mistakes grouped by what they are about (a word, a grammar point, a theme). */
export default function MistakesByPoint() {
  const { t } = useTranslation();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const headingRef = useRef(null);
  const messageRef = useRef(null);

  useEffect(() => {
    let live = true;
    getMistakesByPoint({ days: DAYS })
      .then((res) => {
        if (live) setData(res.data);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [attempt]);

  const markRetry = useRetryFocus({ failed, ready: data !== null, titleRef: headingRef, messageRef });

  const retry = useCallback(() => {
    markRetry();
    setFailed(false);
    setData(null);
    setAttempt((a) => a + 1);
  }, [markRetry]);

  const points = data?.points ?? [];
  const untagged = data?.untagged_mistakes ?? 0;

  let body;
  if (failed) {
    body = (
      <div>
        <p ref={messageRef} tabIndex={-1} role="alert" className="m-0 mb-3 text-body text-fg focus:outline-hidden">
          {t("mistakesByPoint.error")}
        </p>
        <Button variant="secondary" size="sm" onClick={retry}>
          {t("common.retry")}
        </Button>
      </div>
    );
  } else if (data === null) {
    body = (
      <p role="status" aria-live="polite" className="m-0 text-body text-fg-2">
        {t("mistakesByPoint.loading")}
      </p>
    );
  } else {
    body = (
      <>
        {points.length === 0 && untagged === 0 && <p className="m-0 text-body text-fg-2">{t("mistakesByPoint.empty")}</p>}
        {points.length > 0 && (
          // role="list": Safari drops list semantics when list styling is removed.
          <ol role="list" aria-label={t("mistakesByPoint.title")} className="m-0 list-none p-0">
            {points.map(({ point, mistakes, correct_since_last_mistake: right }) => (
              <li key={point.key} className="flex items-baseline gap-3 py-1.5">
                {/* The French label wraps, never truncates. On narrow widths the notes drop beneath it. */}
                <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
                  <span lang="fr" className="basis-full break-words font-editorial text-[18px] text-fg sm:basis-auto">
                    {point.label_fr}
                  </span>
                  {point.label_en && <span className="text-small text-fg-2">{point.label_en}</span>}
                  <span className="text-small text-fg-3">{t(`mistakesByPoint.kind.${point.kind}`)}</span>
                  {right > 0 && (
                    <span className="text-small text-ok">{t("mistakesByPoint.rightSince", { count: right })}</span>
                  )}
                </div>
                <span className="shrink-0 whitespace-nowrap tabular-nums text-pen">
                  {t("mistakesByPoint.count", { count: mistakes })}
                </span>
              </li>
            ))}
          </ol>
        )}
        {untagged > 0 && (
          <p className="m-0 mt-3 text-small text-fg-2">{t("mistakesByPoint.untagged", { count: untagged })}</p>
        )}
      </>
    );
  }

  return (
    <section className={cx(YOU_PANEL, "mb-0")}>
      <h2 ref={headingRef} tabIndex={-1} className="m-0 text-body font-semibold text-fg focus:outline-hidden">
        {t("mistakesByPoint.title")}
      </h2>
      <p className="m-0 mb-3 text-small text-fg-3">{t("mistakesByPoint.window")}</p>
      {body}
    </section>
  );
}
