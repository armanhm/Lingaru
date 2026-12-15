import { cx } from "../../ui";
import { CHAT_FOCUS } from "./styles";

/*
 * The composer of a chat: one glass panel holding the text field, a row of
 * tools and Send. ChatThread places it after the last message, sticky at the
 * bottom of the thread, so it floats over the thread as it scrolls and the
 * last message still scrolls fully above it. On a page declared
 * <Surface sky fill> the thread ends at --menu-clearance (Layout), so the
 * composer sits above the glass menu.
 *
 * Keys: Enter sends, Shift+Enter keeps a new line. `onKeyDown` hears every
 * key first: a page that prevents the default (an open suggestion list
 * taking Enter) stops the send. `onChange` gets the field's change event.
 * Send waits for `canSend` (by default: some text) and is off while
 * `disabled`.
 *
 * Slots, all optional:
 * - `voice`: what shows while the page records the learner's voice. On a
 *   phone it replaces the text field; from sm up it sits under the field.
 * - `tools`: the round buttons before Send (CHAT_TOOL in styles.js).
 * - `above`: floats over the thread just above the panel (a suggestion
 *   list, an attached image, a preview of the message).
 * - `hint`: one quiet line at the foot of the panel, from sm up (keyboard
 *   help; a phone keeps the room for the thread).
 * `label` names the field and `sendLabel` the Send button; `inputRef`,
 * `placeholder` and `fieldProps` go to the field.
 */
export function Composer({
  value,
  onChange,
  onSend,
  onKeyDown,
  voice,
  disabled = false,
  canSend,
  label,
  sendLabel,
  placeholder,
  inputRef,
  fieldProps,
  tools,
  above,
  hint,
}) {
  const ready = !disabled && (canSend ?? value.trim() !== "");

  const handleKeyDown = (e) => {
    onKeyDown?.(e);
    if (e.defaultPrevented) return;
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (ready) onSend();
    }
  };

  return (
    <div className="sticky bottom-3 z-10 mt-2">
      <div className="relative">
        {above}
        <div className="glass rounded-[1.5rem] transition-shadow focus-within:ring-2 focus-within:ring-accent">
          <div data-composer-field="" className={cx(voice && "hidden sm:block")}>
            <textarea
              ref={inputRef}
              value={value}
              onChange={onChange}
              onKeyDown={handleKeyDown}
              placeholder={placeholder}
              aria-label={label}
              rows={2}
              disabled={disabled}
              className="block w-full resize-none bg-transparent px-4 pt-3 pb-1 text-body text-fg placeholder:text-fg-3 focus:outline-hidden disabled:opacity-60"
              {...fieldProps}
            />
          </div>
          {voice && (
            <div data-composer-voice="" className="px-4 pt-3 sm:pt-1">
              {voice}
            </div>
          )}
          <div className="flex items-center gap-1 px-2 pt-1 pb-2">
            {tools}
            <button
              type="button"
              onClick={onSend}
              disabled={!ready}
              className={cx(
                "ml-auto inline-flex min-h-11 items-center gap-1.5 rounded-full bg-accent px-4 text-small font-semibold text-on-accent",
                "transition-opacity duration-150 motion-reduce:transition-none disabled:cursor-not-allowed disabled:opacity-50",
                CHAT_FOCUS,
              )}
            >
              {sendLabel}
              <svg aria-hidden="true" focusable="false" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 19V5m0 0l-7 7m7-7l7 7" />
              </svg>
            </button>
          </div>
          {hint && <div className="hidden px-4 pb-2.5 text-caption text-fg-2 sm:block">{hint}</div>}
        </div>
      </div>
    </div>
  );
}

export default Composer;
