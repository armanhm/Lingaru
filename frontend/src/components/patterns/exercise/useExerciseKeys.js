import { useEffect, useLayoutEffect, useRef } from "react";

/*
 * The keyboard of an exercise. `bindings` maps a key (KeyboardEvent.key, for
 * example " ", "Enter", "ArrowLeft", "1") to what it does; `onLeave` is what
 * Escape does. Escape in a text field only blurs the field, so a learner
 * typing an answer never leaves by accident.
 *
 * Bindings never fire while a text field has focus, with Ctrl, Alt or Meta
 * held, or on a held key's repeats. Space and Enter on a focused button or
 * link keep that control's own action. Keys inside an open dialog belong to
 * the dialog. Other keys (digits, arrows) still fire on a focused button,
 * which is meant: the control's own keys are Space and Enter. A binding that
 * should not also scroll the page calls event.preventDefault().
 *
 * A key some other handler already took (event.defaultPrevented, for example
 * a menu or a widget that handles its own arrows) is left alone. Window
 * listeners run in the order they were added, so this also means two hooks
 * on one page must not bind the same key: the first to take it would win.
 * An exercise's parts keep their keys apart (the bar: Escape; the answer
 * buttons: digits; the page: the rest).
 */

const NOT_TYPED = new Set(["button", "checkbox", "radio", "range", "color", "file", "image", "reset", "submit"]);

function isTextField(el) {
  if (!el || el.nodeType !== 1) return false;
  if (el.isContentEditable) return true;
  const tag = el.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  return tag === "INPUT" && !NOT_TYPED.has((el.getAttribute("type") || "text").toLowerCase());
}

const CONTROL = 'button, a[href], summary, [role="button"], [role="link"], [role="checkbox"], [role="radio"], [role="switch"], [role="tab"], [role="menuitem"]';

export function useExerciseKeys({ onLeave, bindings } = {}) {
  // The latest handlers, read when a key comes, so the listener stays put.
  // Copied in a layout effect, in the same commit as the DOM: a step that
  // comes from a timer (a card flying off) commits outside any event, and its
  // passive effects run later, so a key pressed the moment the next card is
  // on screen would otherwise meet the previous step's bindings and be lost.
  const latest = useRef({ onLeave, bindings });
  useLayoutEffect(() => {
    latest.current = { onLeave, bindings };
  });

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.defaultPrevented) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target;
      if (target?.closest?.('[role="dialog"], [role="alertdialog"]')) return;
      const { onLeave: leave, bindings: keys } = latest.current;
      const typing = isTextField(target);

      if (event.key === "Escape") {
        if (typing) {
          target.blur();
          return;
        }
        if (leave) {
          event.preventDefault();
          leave();
        }
        return;
      }

      if (typing || event.repeat) return;
      const run = keys?.[event.key];
      if (!run) return;
      if ((event.key === " " || event.key === "Enter") && target?.closest?.(CONTROL)) return;
      run(event);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

export default useExerciseKeys;
