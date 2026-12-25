import "@testing-library/jest-dom/vitest";
import { afterEach } from "vitest";
import { act, cleanup, configure, getConfig } from "@testing-library/react";
// Components such as Dialog, Drawer and the toast read their names from i18n.
import "../i18n";

// findBy, waitFor and user-event go on after a timer of 1 ms. On a slow machine it can
// come before React runs the effects of what was just drawn, and a test then looks for
// a request that is not sent yet. So every wait ends with the effects still to come.
const { asyncWrapper } = getConfig();
configure({
  asyncWrapper: async (callback) => {
    const result = await asyncWrapper(callback);
    await act(async () => {});
    return result;
  },
});

afterEach(() => {
  cleanup();
});
