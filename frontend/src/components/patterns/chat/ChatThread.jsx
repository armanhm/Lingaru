/*
 * The thread of a chat: the region that scrolls on its own inside a page
 * declared <Surface sky fill>, holding the messages (a log a screen reader
 * follows) and, after the last one, the `composer` (Composer.jsx), which
 * stays at the bottom. The messages and the composer share one column,
 * about 760 px wide. Bubbles and panels inside are glass; text straight on
 * the sky uses on-sky tokens.
 */
export function ChatThread({ label, composer, children }) {
  return (
    <div data-chat-thread="" className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain">
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-1">
        <div role="log" aria-label={label} className="flex-1 space-y-5 pt-2 pb-4">
          {children}
        </div>
        {composer}
      </div>
    </div>
  );
}

export default ChatThread;
