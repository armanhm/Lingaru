import { describe, it, expect, vi, beforeEach } from "vitest";

const client = vi.hoisted(() => ({ get: vi.fn(() => Promise.resolve({ data: {} })) }));
vi.mock("../client", () => ({ default: client }));

import { getTrendReport } from "../gamification";
import { getKnownWords } from "../progress";

beforeEach(() => client.get.mockClear());

// Part of the Progress page waits for both, so neither may hold it for long.
describe.each([
  ["getKnownWords", getKnownWords, "/progress/srs/words/"],
  ["getTrendReport", getTrendReport, "/gamification/trend/"],
])("%s", (_name, load, path) => {
  it("gives up after four seconds", async () => {
    await load();
    expect(client.get).toHaveBeenCalledWith(path, { timeout: 4000 });
  });
});
