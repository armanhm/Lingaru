import { useId } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { GLASS_FOCUS, cx } from "../ui";
import { formatRelative } from "../../lib/relativeTime";

const REMARK_PLUGINS = [remarkGfm];

// The preview sits inside a link under the card's h2: a link in it would be
// a link inside a link, and a heading in it would break the page's outline.
// Headings read as bold lines, links as their text.
const Line = ({ node: _node, ...props }) => <p className="m-0" {...props} />;
const BoldLine = ({ node: _node, ...props }) => <p className="m-0 font-semibold text-fg" {...props} />;
const PREVIEW_COMPONENTS = {
  p: Line,
  h1: BoldLine,
  h2: BoldLine,
  h3: BoldLine,
  h4: BoldLine,
  h5: BoldLine,
  h6: BoldLine,
  a: ({ node: _node, ...props }) => <span>{props.children}</span>,
  strong: ({ node: _node, ...props }) => <strong className="font-semibold text-fg" {...props} />,
  ul: ({ node: _node, ...props }) => <ul className="m-0 list-disc pl-5" {...props} />,
  ol: ({ node: _node, ...props }) => <ol className="m-0 list-decimal pl-5" {...props} />,
  img: () => null,
};

const CHIP = "rounded-full border border-line px-2.5 py-0.5 text-small text-fg-2";

const MAX_TAGS = 4;

/*
 * One of the learner's notes in the My notes list: a glass card that is a
 * link to the note's editor. From the top: the kind and "Favorite" as quiet
 * chips, the title (two lines at most; a long word breaks), the preview
 * (markdown, three lines at most), up to four tags and "+N", and at the
 * bottom "Shared" and when it last changed. The card fills its grid cell
 * (h-full), so the cards of a row share the row's height. The link is named
 * by the title; the rest describes it.
 */
export function NoteCard({ note }) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const tags = note.tags || [];
  const shown = tags.slice(0, MAX_TAGS);
  const more = tags.length - shown.length;
  const kind = t(`myNotes.kinds.${note.kind}`, { defaultValue: t("myNotes.kinds.freeform") });
  const when = formatRelative(note.updated_at, i18n.language);

  return (
    <Link
      to={`/my-notes/${note.id}`}
      aria-labelledby={`${id}-title`}
      aria-describedby={cx(`${id}-meta ${id}-preview`, shown.length > 0 && `${id}-tags`, `${id}-foot`)}
      className={cx(
        "glass flex h-full min-w-0 flex-col gap-2 rounded-lg p-4 no-underline",
        "transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-(--control-hover)",
        GLASS_FOCUS,
      )}
    >
      <div id={`${id}-meta`} className="flex flex-wrap items-center gap-2">
        <span className={CHIP}>{kind}</span>
        {note.is_favorite && <span className={CHIP}>{t("myNotes.favoriteBadge")}</span>}
      </div>

      <h2
        id={`${id}-title`}
        className="m-0 text-body font-semibold text-fg line-clamp-2 [overflow-wrap:anywhere]"
      >
        {note.title || t("myNotes.untitled")}
      </h2>

      <div id={`${id}-preview`} className="line-clamp-3 text-small text-fg-2 [overflow-wrap:anywhere]">
        {note.body_preview ? (
          <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={PREVIEW_COMPONENTS}>
            {note.body_preview}
          </ReactMarkdown>
        ) : (
          <p className="m-0">{t("myNotes.emptySubtitle")}</p>
        )}
      </div>

      {shown.length > 0 && (
        <div id={`${id}-tags`} className="flex flex-wrap gap-1.5">
          {shown.map((tag) => (
            <span key={tag} className={cx(CHIP, "max-w-full [overflow-wrap:anywhere]")}>
              #{tag}
            </span>
          ))}
          {more > 0 && <span className={CHIP}>+{more}</span>}
        </div>
      )}

      <div id={`${id}-foot`} className="mt-auto flex min-h-7 items-center justify-between gap-2 pt-1 text-small text-fg-2">
        {note.is_public && <span className={CHIP}>{t("myNotes.sharedBadge")}</span>}
        {when && <span className="ml-auto">{when}</span>}
      </div>
    </Link>
  );
}

export default NoteCard;
