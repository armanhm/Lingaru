import { describe, it, expect, vi, beforeEach } from "vitest";
import * as Sentry from "@sentry/react";
import PageErrorBoundary from "../PageErrorBoundary";

vi.mock("@sentry/react", () => ({
  captureException: vi.fn(),
  getClient: vi.fn(),
}));

describe("PageErrorBoundary componentDidCatch", () => {
  beforeEach(() => vi.clearAllMocks());

  it("reports to Sentry when it is initialised", () => {
    Sentry.getClient.mockReturnValue({});
    const error = new Error("boom");
    new PageErrorBoundary({}).componentDidCatch(error, { componentStack: "at Page" });
    expect(Sentry.captureException).toHaveBeenCalledWith(error, {
      extra: { componentStack: "at Page" },
    });
  });

  it("does nothing when Sentry is not initialised", () => {
    Sentry.getClient.mockReturnValue(undefined);
    new PageErrorBoundary({}).componentDidCatch(new Error("x"), { componentStack: "" });
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });
});
