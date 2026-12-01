import { useCallback, useEffect, useRef } from "react";

/**
 * Where focus goes after the learner presses Retry. The Retry button unmounts
 * when the page reloads, so without this focus falls to the document body.
 * On success it moves to the page title (`titleRef`, an element with
 * tabIndex -1), on another failure back to the message (`messageRef`).
 * Call the returned function from the Retry handler.
 */
export function useRetryFocus({ failed, ready, titleRef, messageRef }) {
  const retrying = useRef(false);

  useEffect(() => {
    if (!retrying.current) return;
    if (failed) messageRef?.current?.focus();
    else if (ready) titleRef?.current?.focus();
    else return;
    retrying.current = false;
  }, [failed, ready, titleRef, messageRef]);

  return useCallback(() => {
    retrying.current = true;
  }, []);
}
