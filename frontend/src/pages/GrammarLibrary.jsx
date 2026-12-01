import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { getGrammarTopics } from "../api/grammar";
import {
  Button,
  MarginNote,
  MarkWord,
  SHEET_FOCUS,
  Select,
  Sheet,
  SheetBlock,
  SheetGap,
  SheetLine,
  SheetTitle,
  Skeleton,
  cx,
} from "../components/ui";

const LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"];
const STATUSES = ["not_started", "learning", "practiced", "mastered"];

function Chips({ label, options, value, onChange }) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-2">
      {options.map((o) => {
        const selected = o.key === value;
        return (
          <button
            key={o.key}
            type="button"
            aria-pressed={selected}
            onClick={() => onChange(o.key)}
            className={cx(
              "inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full border px-4 text-body font-medium transition-colors duration-150 ease-out",
              "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-sheet",
              selected
                ? "border-accent bg-accent/10 text-accent"
                : "border-line text-fg-2 hover:border-line-strong hover:text-fg",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

function Row({ t, topic }) {
  const mastered = topic.status === "mastered";
  const percent = Math.round(topic.mastery || 0);
  return (
    <li className="min-w-0">
      <Link
        to={`/grammar/topics/${topic.slug}`}
        className={cx("flex min-h-11 min-w-0 items-start gap-3 py-2.5 leading-6 text-fg hover:text-accent-strong", SHEET_FOCUS)}
      >
        <span className="min-w-0 [overflow-wrap:anywhere]" data-testid="topic-title">{topic.title}</span>
        <span
          aria-hidden="true"
          className="mb-2 hidden min-w-4 flex-1 self-end border-b-2 border-dotted border-pencil opacity-70 sm:block"
        />
        <span className="ml-auto flex shrink-0 items-center gap-3">
          <MarginNote full={topic.cefr_level} />
          {mastered ? (
            <>
              <MarkWord word="Vu" className="block size-7" />
              <span className="sr-only">{t("grammar.library.mastered")}</span>
            </>
          ) : (
            percent > 0 && (
              <MarginNote full={`${percent}%`} srText={t("grammar.library.percent", { percent })} />
            )
          )}
        </span>
      </Link>
    </li>
  );
}

export default function GrammarLibrary() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const [topics, setTopics] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [statusFilter, setStatusFilter] = useState("all");
  // Categories seen so far, so choosing one does not remove the others.
  const [known, setKnown] = useState({});
  const messageRef = useRef(null);
  const retrying = useRef(false);

  const category = params.get("category") || "";
  const level = params.get("level") || "";

  useEffect(() => {
    let live = true;
    getGrammarTopics({ category: category || undefined, level: level || undefined })
      .then((res) => {
        if (!live) return;
        setTopics(res.data);
        setKnown((prev) => {
          const next = { ...prev };
          res.data.forEach((tp) => {
            next[tp.category_slug] = tp.category_name;
          });
          return next;
        });
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [category, level, attempt]);

  // After Retry fails again, focus returns to the message.
  useEffect(() => {
    if (failed && retrying.current) {
      messageRef.current?.focus();
      retrying.current = false;
    }
  }, [failed]);

  const retry = useCallback(() => {
    retrying.current = true;
    setFailed(false);
    setTopics(null);
    setAttempt((a) => a + 1);
  }, []);

  const visible = useMemo(
    () => (topics || []).filter((tp) => statusFilter === "all" || tp.status === statusFilter),
    [topics, statusFilter],
  );

  const setParam = (name, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(name, value);
    else next.delete(name);
    setParams(next, { replace: true });
  };

  const all = t("grammar.library.all");
  const back = (
    <SheetLine>
      <Link to="/grammar" className={cx("sheet-hit relative text-fg-2 hover:text-accent-strong", SHEET_FOCUS)}>
        {t("grammar.back")}
      </Link>
    </SheetLine>
  );

  let body;
  if (failed) {
    body = (
      <SheetBlock>
        <p ref={messageRef} tabIndex={-1} role="alert" className="m-0 mb-4 text-fg focus:outline-hidden">
          {t("grammar.library.error")}
        </p>
        <Button variant="secondary" onClick={retry}>{t("common.retry")}</Button>
      </SheetBlock>
    );
  } else if (topics === null) {
    body = (
      <div role="status" aria-live="polite">
        <span className="sr-only">{t("grammar.library.loading")}</span>
        <div aria-hidden="true">
          <Skeleton className="mb-3 h-4 w-full rounded-sm" />
          <Skeleton className="h-24 w-full rounded-sm" />
        </div>
      </div>
    );
  } else {
    const options = Object.entries(known);
    if (category && !known[category]) options.push([category, category]);
    body = (
      <>
        <SheetBlock className="mb-6 space-y-4">
          <label className="block">
            <span className="mb-1 block text-fg-2">{t("grammar.library.category")}</span>
            <Select value={category} onChange={(e) => setParam("category", e.target.value)} wrapperClassName="max-w-sm">
              <option value="">{t("grammar.library.allCategories")}</option>
              {options.map(([slug, name]) => (
                <option key={slug} value={slug}>{name}</option>
              ))}
            </Select>
          </label>
          <Chips
            label={t("grammar.library.levelsLabel")}
            value={level || "all"}
            onChange={(k) => setParam("level", k === "all" ? "" : k)}
            options={[{ key: "all", label: all }, ...LEVELS.map((l) => ({ key: l, label: l }))]}
          />
          <Chips
            label={t("grammar.library.statusLabel")}
            value={statusFilter}
            onChange={setStatusFilter}
            options={[{ key: "all", label: all }, ...STATUSES.map((s) => ({ key: s, label: t(`grammar.status.${s}`) }))]}
          />
        </SheetBlock>
        {visible.length === 0 ? (
          <SheetLine>
            <p className="m-0 text-fg-2">{t("grammar.library.empty")}</p>
          </SheetLine>
        ) : (
          <ul role="list" aria-label={t("grammar.library.listLabel")} className="m-0 list-none p-0">
            {visible.map((topic) => (
              <Row key={topic.id} t={t} topic={topic} />
            ))}
          </ul>
        )}
      </>
    );
  }

  return (
    <Sheet>
      {back}
      <SheetTitle>{t("grammar.library.title")}</SheetTitle>
      <SheetLine className="-mt-3 mb-2 md:-mt-5">
        <p className="m-0 text-fg-2">{t("grammar.library.description")}</p>
      </SheetLine>
      <SheetGap />
      {body}
    </Sheet>
  );
}
