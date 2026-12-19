import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import axios, { AxiosError } from "axios";

const nav = vi.hoisted(() => ({ goTo: vi.fn() }));
vi.mock("../navigate", () => ({ goTo: nav.goTo }));

import client from "../client";

/*
 * Drives the real response interceptor through a stub adapter: every request
 * (the app's client and the bare refresh call) lands in `routes`, keyed by
 * method and URL, and answers with a status or a network failure.
 */
let routes;
let calls;
function adapter(config) {
  const key = `${config.method.toUpperCase()} ${config.url.replace(/^\/api/, "")}`;
  calls.push(key);
  const answer = routes[key];
  if (answer === "network") return Promise.reject(new AxiosError("Network Error", AxiosError.ERR_NETWORK, config));
  const status = typeof answer === "number" ? answer : answer?.status ?? 404;
  const response = { status, data: answer?.data ?? {}, headers: {}, config, statusText: "" };
  if (status >= 200 && status < 300) return Promise.resolve(response);
  return Promise.reject(new AxiosError(`HTTP ${status}`, AxiosError.ERR_BAD_RESPONSE, config, null, response));
}

const tokens = () => [localStorage.getItem("access_token"), localStorage.getItem("refresh_token")];

describe("the client's refresh on 401", () => {
  let saved;
  beforeEach(() => {
    saved = [axios.defaults.adapter, client.defaults.adapter];
    axios.defaults.adapter = adapter;
    client.defaults.adapter = adapter;
    routes = {};
    calls = [];
    nav.goTo.mockReset();
    localStorage.clear();
    localStorage.setItem("access_token", "old");
    localStorage.setItem("refresh_token", "r");
    window.history.pushState({}, "", "/practice/exam/listening?part=2#q3");
  });
  afterEach(() => {
    [axios.defaults.adapter, client.defaults.adapter] = saved;
    window.history.pushState({}, "", "/");
  });

  it("retries with the new access token when the refresh succeeds", async () => {
    routes["GET /users/me/"] = 401;
    routes["POST /users/token/refresh/"] = { status: 200, data: { access: "new" } };
    client.defaults.adapter = (config) => {
      if (config.url === "/users/me/" && config.headers.Authorization === "Bearer new") {
        return Promise.resolve({ status: 200, data: { username: "ada" }, headers: {}, config });
      }
      return adapter(config);
    };
    const res = await client.get("/users/me/");
    expect(res.data).toEqual({ username: "ada" });
    expect(localStorage.getItem("access_token")).toBe("new");
    expect(nav.goTo).not.toHaveBeenCalled();
  });

  it("signs out on a refused refresh and sends the learner to sign in with the page kept, once", async () => {
    routes["GET /users/me/"] = 401;
    routes["POST /users/token/refresh/"] = 401;
    await expect(client.get("/users/me/")).rejects.toMatchObject({ response: { status: 401 } });
    expect(tokens()).toEqual([null, null]);
    expect(nav.goTo).toHaveBeenCalledTimes(1);
    expect(nav.goTo).toHaveBeenCalledWith("/login?next=%2Fpractice%2Fexam%2Flistening%3Fpart%3D2%23q3");
    expect(calls).toEqual(["GET /users/me/", "POST /users/token/refresh/"]);
  });

  it("signs out on a 400 from the refresh too", async () => {
    routes["GET /users/me/"] = 401;
    routes["POST /users/token/refresh/"] = 400;
    await expect(client.get("/users/me/")).rejects.toBeTruthy();
    expect(tokens()).toEqual([null, null]);
    expect(nav.goTo).toHaveBeenCalledTimes(1);
  });

  it("does not redirect again when the learner is already on the sign-in page", async () => {
    window.history.pushState({}, "", "/login?next=%2Fpractice");
    routes["GET /users/me/"] = 401;
    routes["POST /users/token/refresh/"] = 401;
    await expect(client.get("/users/me/")).rejects.toBeTruthy();
    expect(tokens()).toEqual([null, null]);
    expect(nav.goTo).not.toHaveBeenCalled();
  });

  it.each([["a network failure", "network"], ["a 503", 503]])(
    "keeps both tokens and stays on the page when the refresh meets %s",
    async (_, answer) => {
      routes["GET /users/me/"] = 401;
      routes["POST /users/token/refresh/"] = answer;
      const err = await client.get("/users/me/").catch((e) => e);
      expect(err.response?.status).not.toBe(401);
      expect(tokens()).toEqual(["old", "r"]);
      expect(nav.goTo).not.toHaveBeenCalled();
    },
  );
});
