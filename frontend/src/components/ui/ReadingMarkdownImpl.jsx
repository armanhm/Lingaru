import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { SHEET_FOCUS } from "./Sheet";

const REMARK_PLUGINS = [remarkGfm];

const MARKDOWN_COMPONENTS = {
  p: (props) => <p className="my-3 leading-[1.7] text-fg" {...props} />,
  strong: (props) => <strong className="font-semibold text-accent-strong" {...props} />,
  a: (props) => <a className={`text-accent-strong underline ${SHEET_FOCUS}`} {...props} />,
  ul: (props) => <ul className="my-3 list-disc pl-6 marker:text-fg-3" {...props} />,
  ol: (props) => <ol className="my-3 list-decimal pl-6 marker:text-fg-3" {...props} />,
  li: (props) => <li className="my-1 leading-[1.6] text-fg" {...props} />,
  code: (props) => <code className="rounded-sm border border-line-soft px-1 font-mono text-[0.9em] text-fg" {...props} />,
  pre: (props) => (
    <pre
      className="my-3 overflow-x-auto rounded-sm border border-line-soft p-3 text-small [&_code]:border-0 [&_code]:p-0"
      {...props}
    />
  ),
  blockquote: (props) => <blockquote className="my-3 border-l-2 border-line pl-4 text-fg-2" {...props} />,
  table: (props) => (
    <div className="my-3 overflow-x-auto">
      <table className="w-full border-collapse text-left text-small" {...props} />
    </div>
  ),
  th: (props) => <th className="border-b border-line-strong px-2 py-2 font-semibold text-fg" {...props} />,
  td: (props) => <td className="border-b border-line-soft px-2 py-2 align-top text-fg" {...props} />,
};

// `demoteHeadings`: each heading one level down (h1 becomes h2 ... h6 stays
// h6), for text that sits under the page's own h1. Each is set visibly: the
// page's base styles leave a bare heading at body size.
const HEADING = "mb-2 mt-6 font-semibold leading-[1.3] text-fg";
const demoted = (Tag, size) =>
  function DemotedHeading({ node: _node, className: _className, ...props }) {
    return <Tag className={`${HEADING} ${size}`} {...props} />;
  };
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
