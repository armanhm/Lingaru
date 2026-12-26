import { cx } from "../../ui";

/*
 * One message in a chat thread. `from="me"`: the learner, on the right, in
 * glass tinted with the accent. `from="tutor"`: the tutor, on the left, in
 * plain glass. The tail is the one sharper corner at the bottom, on the
 * speaker's side. `children` is the message itself (markdown already
 * rendered by the page).
 *
 * Around the bubble, all optional:
 * - `label` names the speaker above it, straight on the sky (on-sky text);
 * - `action` is one small control in the corner opposite the tail (listen),
 *   shown on hover and whenever it has keyboard focus;
 * - `footer` sits under the bubble, at its width: cards, audio, a saved note.
 *   Text the footer puts straight on the sky uses on-sky tokens (fg, link-sky).
 *
 * The learner's fill is its own sky layer, the accent tint (glass-bubble,
 * sky.bubble in tokens.json): fg on it is gated over every phase and weather.
 * Only fg goes straight on it; a Correction brings its own sheet-filled inset.
 */
export function Bubble({ from, label, action, footer, children }) {
  const me = from === "me";
  return (
    <div data-bubble-row="" className={cx("flex", me ? "justify-end" : "justify-start")}>
      <div className={cx("flex min-w-0 max-w-[88%] flex-col sm:max-w-[78%]", me ? "items-end" : "items-start")}>
        {label && <p className="mb-1 px-1 text-caption font-medium text-fg">{label}</p>}
        <div
          data-bubble={me ? "me" : "tutor"}
          className={cx(
            "group/bubble relative max-w-full rounded-[1.25rem] px-4 py-3 text-body text-fg [overflow-wrap:anywhere]",
            me ? "glass-bubble rounded-br-md" : "glass rounded-bl-md",
          )}
        >
          {children}
          {action && (
            <div
              data-hit="bubble"
              className={cx(
                "absolute -bottom-3 opacity-0 transition-opacity duration-150 motion-reduce:transition-none",
                "group-hover/bubble:opacity-100 focus-within:opacity-100",
                me ? "left-2" : "right-2",
              )}
            >
              {action}
            </div>
          )}
        </div>
        {footer}
      </div>
    </div>
  );
}

export default Bubble;
