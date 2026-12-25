import { useCallback, useLayoutEffect, useRef } from "react";

/**
 * Where focus goes after the learner presses Retry. The Retry button unmounts
 * when the page reloads, so without this focus falls to the document body.
 * On success it moves to the page title (`titleRef`, an element with
 * tabIndex -1), on another failure back to the message (`messageRef`).
 * Call the returned function from the Retry handler. Where the message stays on
 * screen while the page asks again, `settled` is a number that changes with
 * each answer, so a second failure is noticed too.
 *
 * The move is a layout effect: it runs in the same commit that shows the page,
 * so focus is in place the moment the new content is in the DOM. A passive
 * effect runs after paint, and anything that reacts to the DOM change first
 * (a test's findBy, a screen reader's live region) could see focus still on
 * the body.
 */
export function useRetryFocus({ failed, ready, titleRef, messageRef, settled }) {
  const retrying = useRef(false);

  useLayoutEffect(() => {
    if (!retrying.current) return;
    if (failed) messageRef?.current?.focus();
    else if (ready) titleRef?.current?.focus();
    else return;
    retrying.current = false;
  }, [failed, ready, titleRef, messageRef, settled]);

  return useCallback(() => {
    retrying.current = true;
  }, []);
}
