import * as Sentry from "@sentry/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { initSentry } from "./sentry";

describe("initSentry", () => {
  afterEach(async () => {
    await Sentry.getClient()?.close(0);
    vi.unstubAllEnvs();
  });

  // First: once a client exists it stays for the rest of the file.
  it("does nothing without a DSN", () => {
    vi.stubEnv("VITE_SENTRY_DSN", "");

    initSentry();

    expect(Sentry.getClient()).toBeUndefined();
  });

  it("collects no query strings and no user details", () => {
    vi.stubEnv("VITE_SENTRY_DSN", "https://publickey@o0.ingest.example.invalid/1");
    vi.stubEnv("VITE_SENTRY_TRACES_SAMPLE_RATE", "0");

    initSentry();

    const options = Sentry.getClient().getDataCollectionOptions();
    expect(options.urlQueryParams).toBe(false);
    expect(options.userInfo).toBe(false);
  });
});
