import { cx } from "../../ui";

/*
 * The thread of a chat: the region that scrolls on its own inside a page
 * declared <Surface sky fill>, holding the messages (a log a screen reader
 * follows) and, after the last one, the `composer` (Composer.jsx), which
 * stays at the bottom. The messages and the composer share one column,
 * about 760 px wide. Bubbles and panels inside are glass; text straight on
 * the sky uses on-sky tokens. `foot` stands between the messages and the
 * composer, outside the log: a page's own controls, which say themselves what
 * they have to say (the questions of Grammar Coach).
 */
export function ChatThread({ label, composer, foot, children }) {
  return (
    <div data-chat-thread="" className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain">
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-1">
        <div role="log" aria-label={label} className={cx("space-y-5 pt-2 pb-4", !foot && "flex-1")}>
          {children}
        </div>
        {foot && <div className="flex-1">{foot}</div>}
        {composer}
      </div>
    </div>
  );
}

export default ChatThread;
