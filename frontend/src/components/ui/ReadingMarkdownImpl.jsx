import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { cx } from "./cx";
import { SHEET_FOCUS } from "./Sheet";

const REMARK_PLUGINS = [remarkGfm];

// Each element with the sheet's classes, plus any react-markdown gives it (a
// fenced block's `language-*`). `node` is react-markdown's own and stays off
// the DOM.
const styled = (Tag, classes) =>
  function Styled({ node: _node, className, ...props }) {
    return <Tag className={cx(classes, className)} {...props} />;
  };

// Each heading is set visibly: the page's base styles leave a bare heading at
// body size. Text from a model or a learner picks its levels freely, so they
// all become one level, under the section heading around the text.
const HEADING = "mb-2 mt-6 font-semibold leading-[1.3] text-fg";
const Heading = styled("h3", cx(HEADING, "text-[1.125em]"));

const Table = styled("table", "w-full border-collapse text-left text-small");

const MARKDOWN_COMPONENTS = {
  h1: Heading,
  h2: Heading,
  h3: Heading,
  h4: Heading,
  h5: Heading,
  h6: Heading,
  p: styled("p", "my-3 leading-[1.7] text-fg"),
  strong: styled("strong", "font-semibold text-accent-strong"),
  a: styled("a", `text-accent-strong underline ${SHEET_FOCUS}`),
  ul: styled("ul", "my-3 list-disc pl-6 marker:text-fg-3"),
  ol: styled("ol", "my-3 list-decimal pl-6 marker:text-fg-3"),
  li: styled("li", "my-1 leading-[1.6] text-fg"),
  code: styled("code", "rounded-sm border border-line-soft px-1 font-mono text-[0.9em] text-fg"),
  pre: styled("pre", "my-3 overflow-x-auto rounded-sm border border-line-soft p-3 text-small [&_code]:border-0 [&_code]:p-0"),
  blockquote: styled("blockquote", "my-3 border-l-2 border-line pl-4 text-fg-2"),
  table: (props) => (
    <div className="my-3 overflow-x-auto">
      <Table {...props} />
    </div>
  ),
  th: styled("th", "border-b border-line-strong px-2 py-2 font-semibold text-fg"),
  td: styled("td", "border-b border-line-soft px-2 py-2 align-top text-fg"),
};

// `demoteHeadings`: each heading one level down (h1 becomes h2 ... h6 stays
// h6), for text that sits right under the page's own h1 and keeps its outline.
const demoted = (Tag, size) => styled(Tag, cx(HEADING, size));
const DEMOTED_COMPONENTS = {
  ...MARKDOWN_COMPONENTS,
  h1: demoted("h2", "text-[1.25em]"),
  h2: demoted("h3", "text-[1.125em]"),
  h3: demoted("h4", "text-body"),
  h4: demoted("h5", "text-body"),
  h5: demoted("h6", "text-body"),
  h6: demoted("h6", "text-body"),
};

/**
 * Markdown (with GFM tables) set for a sheet: plain tables with hairline row
 * separators. `demoteHeadings` moves its headings one level down, for text
 * under a page title (a learner's shared note), so the page keeps one h1.
 */
export default function ReadingMarkdownImpl({ children, demoteHeadings = false }) {
  return (
    <div className="max-w-[70ch] text-body">
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={demoteHeadings ? DEMOTED_COMPONENTS : MARKDOWN_COMPONENTS}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
