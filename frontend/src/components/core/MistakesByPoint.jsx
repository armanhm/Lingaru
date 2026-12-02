import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getMistakesByPoint } from "../../api/core";
import { useRetryFocus } from "../../hooks/useRetryFocus";
import { Button, RuledList } from "../ui";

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

  const rows = (data?.points ?? []).map(({ point, mistakes, correct_since_last_mistake: right }) => ({
    key: point.key,
    name: (
      <>
        <span lang="fr" className="font-editorial text-[18px] text-fg">
          {point.label_fr}
        </span>
        {point.label_en && <span className="ml-2 text-small text-fg-2">{point.label_en}</span>}
        <span className="ml-2 text-small text-fg-3">{t(`mistakesByPoint.kind.${point.kind}`)}</span>
      </>
    ),
    value: (
      <>
        {right > 0 && (
          <span className="mr-3 text-small text-ok">{t("mistakesByPoint.rightSince", { count: right })}</span>
        )}
        <span className="text-pen">{t("mistakesByPoint.count", { count: mistakes })}</span>
      </>
    ),
  }));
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
        {rows.length === 0 && untagged === 0 && <p className="m-0 text-body text-fg-2">{t("mistakesByPoint.empty")}</p>}
        {rows.length > 0 && <RuledList rows={rows} label={t("mistakesByPoint.title")} />}
        {untagged > 0 && (
          <p className="m-0 mt-3 text-small text-fg-2">{t("mistakesByPoint.untagged", { count: untagged })}</p>
        )}
      </>
    );
  }

  return (
    <section className="mb-6 rounded-[6px] border border-line bg-sheet p-4">
      <h2 ref={headingRef} tabIndex={-1} className="m-0 text-body font-semibold text-fg focus:outline-hidden">
        {t("mistakesByPoint.title")}
      </h2>
      <p className="m-0 mb-3 text-small text-fg-3">{t("mistakesByPoint.window")}</p>
      {body}
    </section>
  );
}
