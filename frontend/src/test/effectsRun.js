import { act } from "@testing-library/react";

/*
 * Runs the effects still to come. An awaited element can be in the page a
 * moment before the effect that listens on window or document has run, on a
 * loaded CI runner. Await this before sending such an event (beforeunload,
 * online, visibilitychange, popstate, a key).
 */
export const effectsRun = () => act(async () => {});
