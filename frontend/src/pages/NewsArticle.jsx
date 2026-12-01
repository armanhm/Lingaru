import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useRetryFocus } from "../hooks/useRetryFocus";
import { getNewsArticle, interactWithNews } from "../api/news";
import { useAuth } from "../contexts/AuthContext";
import AudioPlayButton from "../components/AudioPlayButton";
import { fullDate } from "../lib/frenchDate";
import {
  Button,
  Example,
  Formula,
  MarginNote,
  Prose,
  SHEET_FOCUS,
  Sheet,
  SheetBlock,
  SheetGap,
  SheetHeading,
  SheetLine,
  SheetTitle,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  TranslationToggle,
  cx,
} from "../components/ui";

/*
 * A news article, opened: one sheet. The paper's name and the day are the
 * note at the top; then the title, the article in the language being learned
 * with its translation closed beneath, and the vocabulary, expressions and
 * grammar points in tabs. For a learner of English the two texts swap.
 */

function Empty({ children }) {
  return <p className="m-0 text-fg-2">{children}</p>;
}

// The generator writes examples in French only. A learner of French reads it
// as the lead sentence, with its play button. For a learner of English it is
// a quiet translation line (no play button: the speech call takes no language
// and cannot be relied on to speak French).
function FrenchExample({ text, learnsEnglish, className }) {
  if (!text) return null;
  if (learnsEnglish) {
    return (
      <p lang="fr" className={cx("m-0 max-w-[70ch] text-small leading-[1.5] text-fg-2", className)}>
        {text}
      </p>
    );
  }
  return (
    <div className={cx("flex min-w-0 items-start gap-1", className)}>
      <Example text={text} lang="fr" />
      <AudioPlayButton text={text} />
    </div>
  );
}

function Word({ item, learnsEnglish, lang }) {
  const headword = learnsEnglish ? item.english : item.french;
  const translation = learnsEnglish ? item.french : item.english;
  return (
    <li className="min-w-0 border-b border-line-soft py-4 first:pt-0 last:border-b-0">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
        <span lang={lang} className="font-editorial text-[22px] leading-[1.3] text-fg [overflow-wrap:anywhere]">
          {headword}
        </span>
        {item.pos && <MarginNote full={item.pos} lang="fr" />}
        <AudioPlayButton text={headword} />
      </div>
      <p className="m-0 text-body text-fg-2">{translation}</p>
      <FrenchExample text={item.example_fr} learnsEnglish={learnsEnglish} className="mt-2" />
    </li>
  );
}

function Expression({ item, learnsEnglish, lang }) {
  const headword = learnsEnglish ? item.en : item.fr;
  const translation = learnsEnglish ? item.fr : item.en;
  return (
    <li className="min-w-0 border-b border-line-soft py-4 first:pt-0 last:border-b-0">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
        <span lang={lang} className="font-editorial text-[22px] leading-[1.3] text-fg [overflow-wrap:anywhere]">
          {headword}
        </span>
        <AudioPlayButton text={headword} />
      </div>
      <p className="m-0 text-body text-fg-2">{translation}</p>
      {item.note && <p className="m-0 mt-1 max-w-[70ch] text-small text-fg-2">{item.note}</p>}
    </li>
  );
}

function GrammarPoint({ item, learnsEnglish }) {
  return (
    <article className="mb-8 min-w-0 last:mb-0">
      <SheetHeading level={3}>{item.title}</SheetHeading>
      {item.explanation && (
        <Prose>
          <p className="m-0">{item.explanation}</p>
        </Prose>
      )}
      {item.formula && <Formula>{item.formula}</Formula>}
      <FrenchExample text={item.example_fr} learnsEnglish={learnsEnglish} className="mt-3" />
    </article>
  );
}

// Keyed by id, so moving to another article starts from a clean state.
export default function NewsArticle() {
  const { id } = useParams();
  return <ArticleSheet key={id} id={id} />;
}

function ArticleSheet({ id }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const [article, setArticle] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [tab, setTab] = useState("vocabulary");
  const messageRef = useRef(null);
  const titleRef = useRef(null);

  useEffect(() => {
    let live = true;
    getNewsArticle(id)
      .then((res) => {
        if (live) setArticle(res.data);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [id, attempt]);

  // Award XP on first read (fire and forget)
  useEffect(() => {
    if (article && !article.interacted) {
      interactWithNews(article.id).catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [article?.id]);

  // After Retry, focus goes to the title (success) or the message (failure).
  const markRetry = useRetryFocus({ failed, ready: article !== null, titleRef, messageRef });

  const retry = useCallback(() => {
    markRetry();
    setFailed(false);
    setArticle(null);
    setAttempt((a) => a + 1);
  }, [markRetry]);

  const backLink = (
    <SheetLine>
      <Link to="/news" className={cx("sheet-hit relative text-fg-2 hover:text-accent-strong", SHEET_FOCUS)}>
        {t("news.backToNews")}
      </Link>
    </SheetLine>
  );

  if (failed) {
    return (
      <Sheet>
        {backLink}
        <SheetBlock className="mt-4">
          <p ref={messageRef} tabIndex={-1} role="alert" className="m-0 mb-4 text-fg focus:outline-hidden">
            {t("news.articleError")}
          </p>
          <Button variant="secondary" onClick={retry}>{t("common.retry")}</Button>
        </SheetBlock>
      </Sheet>
    );
  }

  if (!article) {
    return (
      <Sheet>
        <div role="status" aria-live="polite">
          <span className="sr-only">{t("news.loadingArticle")}</span>
          <div aria-hidden="true">
            <Skeleton className="mb-5 h-10 w-2/3 rounded-sm" />
            <Skeleton className="mb-3 h-4 w-full rounded-sm" />
            <Skeleton className="h-24 w-full rounded-sm" />
          </div>
        </div>
      </Sheet>
    );
  }

  const learnsEnglish = (user?.target_language || "fr") === "en";
  const lang = learnsEnglish ? "en" : "fr";
  const text = learnsEnglish ? article.article_en : article.article_fr;
  const translation = learnsEnglish ? article.article_fr : article.article_en;
  const translationLang = learnsEnglish ? "fr" : "en";

  const vocabulary = article.vocabulary || [];
  const expressions = article.expressions || [];
  const grammarPoints = article.grammar_points || [];
  const counts = { vocabulary: vocabulary.length, expressions: expressions.length, grammar: grammarPoints.length };

  const paper = ["Le Journal de Lingaru", article.generated_at ? fullDate(article.generated_at) : null]
    .filter(Boolean)
    .join(" · ");
  const hasSource = article.source_name || article.source_url;

  return (
    <Sheet>
      {backLink}
      <SheetTitle ref={titleRef} note={article.level}>{article.title}</SheetTitle>
      <div className="-mt-3 mb-6 flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1">
        <MarginNote full={paper} lang="fr" />
        {article.read_minutes && <MarginNote full={t("news.readMinutes", { count: article.read_minutes })} />}
      </div>
      {article.summary && <p className="m-0 mb-4 max-w-[70ch] text-fg-2">{article.summary}</p>}

      {hasSource && (
        <p className="m-0 mb-6 flex min-w-0 flex-wrap items-baseline gap-x-3 text-small text-fg-2">
          <span>{t("news.sourceLabel")}</span>
          {article.source_name && <span className="text-fg">{article.source_name}</span>}
          {article.source_url && (
            <a
              href={article.source_url}
              target="_blank"
              rel="noopener noreferrer"
              className={cx("sheet-hit relative text-accent-strong underline", SHEET_FOCUS)}
            >
              {t("news.readOriginal")}
              <span className="sr-only"> {t("news.opensInNewTab")}</span>
            </a>
          )}
        </p>
      )}

      <section aria-label={t("news.articleLabel")}>
        <div className="mb-3 flex items-center gap-1 text-small text-fg-2">
          <AudioPlayButton text={text} label={t("news.listenArticle")} />
          <span aria-hidden="true">{t("news.listenArticle")}</span>
        </div>
        <Prose>
          <div lang={lang} className="whitespace-pre-line">{text}</div>
        </Prose>
        {translation && (
          <TranslationToggle>
            <div lang={translationLang} className="whitespace-pre-line">{translation}</div>
          </TranslationToggle>
        )}
        <SheetGap />
      </section>

      <section aria-labelledby="article-learn">
        <SheetHeading>
          <span id="article-learn">{t("news.learnFromArticle")}</span>
        </SheetHeading>
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList aria-label={t("news.learnFromArticle")} className="flex-wrap">
            {["vocabulary", "expressions", "grammar"].map((key) => (
              <TabsTrigger key={key} value={key}>
                {t(`news.tabs.${key}`)}
                {counts[key] > 0 && (
                  <>
                    <span className="sr-only">, </span>
                    <span className="ml-1.5 text-small text-fg-3">{counts[key]}</span>
                  </>
                )}
              </TabsTrigger>
            ))}
          </TabsList>

          <TabsContent value="vocabulary">
            {vocabulary.length ? (
              <ul role="list" aria-label={t("news.tabs.vocabulary")} className="m-0 list-none p-0">
                {vocabulary.map((item, i) => (
                  <Word key={i} item={item} learnsEnglish={learnsEnglish} lang={lang} />
                ))}
              </ul>
            ) : (
              <Empty>{t("news.empty.vocabulary")}</Empty>
            )}
          </TabsContent>
          <TabsContent value="expressions">
            {expressions.length ? (
              <ul role="list" aria-label={t("news.tabs.expressions")} className="m-0 list-none p-0">
                {expressions.map((item, i) => (
                  <Expression key={i} item={item} learnsEnglish={learnsEnglish} lang={lang} />
                ))}
              </ul>
            ) : (
              <Empty>{t("news.empty.expressions")}</Empty>
            )}
          </TabsContent>
          <TabsContent value="grammar">
            {grammarPoints.length ? (
              grammarPoints.map((item, i) => <GrammarPoint key={i} item={item} learnsEnglish={learnsEnglish} />)
            ) : (
              <Empty>{t("news.empty.grammar")}</Empty>
            )}
          </TabsContent>
        </Tabs>
      </section>
    </Sheet>
  );
}
