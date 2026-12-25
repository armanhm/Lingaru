import { describe, it, expect, vi } from "vitest";

const client = vi.hoisted(() => ({ get: vi.fn(() => Promise.resolve({ data: {} })) }));
vi.mock("../client", () => ({ default: client }));

import { getKnownWords } from "../progress";

describe("getKnownWords", () => {
  it("gives up after a few seconds, as part of the Progress page waits for it", async () => {
    await getKnownWords();
    const [url, config] = client.get.mock.calls[0];
    expect(url).toBe("/progress/srs/words/");
    expect(config.timeout).toBeGreaterThan(0);
    expect(config.timeout).toBeLessThanOrEqual(5000);
  });
});
