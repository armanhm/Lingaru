import { useCallback, useEffect, useRef } from "react";

/*
 * Where focus goes when the answer to an open question is stored. The control
 * the learner used unmounts then, so focus moves to what replaced it, which is
 * read out. An answer that was there from the start takes no focus, nor does
 * one sent on an earlier visit that arrives while the learner is elsewhere on
 * the page: only one sent from here (`sending()` says so), or one that takes
 * the place of the control that holds focus.
 *
 * `answeredRef` goes on the answered block and `formProps` on the element
 * around the open question's controls.
 */
export function useAnsweredFocus(answer) {
  const answeredRef = useRef(null);
  const wasOpen = useRef(!answer);
  const sentHere = useRef(false);
  const holdsFocus = useRef(false);

  useEffect(() => {
    if (answer && wasOpen.current && (sentHere.current || holdsFocus.current)) answeredRef.current?.focus();
    wasOpen.current = !answer;
  }, [answer]);

  const sending = useCallback(() => {
    sentHere.current = true;
  }, []);
  const onFocus = useCallback(() => {
    holdsFocus.current = true;
  }, []);
  // A control that unmounts under the focus sends no blur, so this stays true then.
  const onBlur = useCallback(() => {
    holdsFocus.current = false;
  }, []);

  return { answeredRef, formProps: { onFocus, onBlur }, sending };
}
