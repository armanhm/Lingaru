import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { AxiosError, AxiosHeaders } from "axios";

vi.mock("../navigate", () => ({ goTo: vi.fn() }));

import client, { postKeepalive } from "../client";
import { onNewBadges } from "../../lib/newBadges";

/* Every answer of the API passes through the client: the header that says "a badge was earned" is heard there. */
describe("the X-New-Badges header", () => {
  const heard = vi.fn();
  let stop;
  let adapter;
  const answering = (status, headers) => (config) => {
    const response = { status, data: {}, headers: new AxiosHeaders(headers), config, statusText: "" };
    return status < 400
      ? Promise.resolve(response)
      : Promise.reject(new AxiosError(`HTTP ${status}`, AxiosError.ERR_BAD_RESPONSE, config, null, response));
  };

  beforeEach(() => {
    heard.mockReset();
    stop = onNewBadges(heard);
    adapter = client.defaults.adapter;
  });
  afterEach(() => {
    stop();
    client.defaults.adapter = adapter;
    vi.unstubAllGlobals();
  });

  it("is told once for an answer that has it, as a browser spells it", async () => {
    client.defaults.adapter = answering(200, { "x-new-badges": "1" });
    await client.post("/practice/answer/", {});
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("is not told for an answer without it", async () => {
    client.defaults.adapter = answering(200, {});
    await client.post("/practice/answer/", {});
    expect(heard).not.toHaveBeenCalled();
  });

  it("is told for a failed answer too: the badge was saved before the failure", async () => {
    client.defaults.adapter = answering(500, { "x-new-badges": "1" });
    await expect(client.post("/practice/answer/", {})).rejects.toThrow("HTTP 500");
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("is told for a save that outlives the page", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ "X-New-Badges": "1" }),
        json: () => Promise.resolve({}),
      }),
    );
    await postKeepalive("/x/", {});
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("is told to nobody once the listener has gone", async () => {
    stop();
    client.defaults.adapter = answering(200, { "x-new-badges": "1" });
    await client.post("/practice/answer/", {});
    expect(heard).not.toHaveBeenCalled();
  });
});
