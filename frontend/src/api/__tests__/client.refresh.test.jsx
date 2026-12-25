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

  it("never retries a request as another learner who signed in from another tab", async () => {
    const tokenOf = (id, n) => `e30.${btoa(JSON.stringify({ user_id: String(id), n }))}.sig`;
    localStorage.setItem("access_token", tokenOf(1, 1));
    const sentAs = [];
    // Learner 2 signs in while learner 1's request is on its way; or only
    // their refresh token is there yet, and the refresh answers for them.
    for (const access of [tokenOf(2, 1), tokenOf(1, 1)]) {
      localStorage.setItem("access_token", tokenOf(1, 1));
      routes["POST /users/token/refresh/"] = { status: 200, data: { access: tokenOf(2, 2) } };
      client.defaults.adapter = (config) => {
        if (config.url !== "/progress/srs/review/") return adapter(config);
        sentAs.push(config.headers.Authorization);
        localStorage.setItem("access_token", access);
        localStorage.setItem("refresh_token", "r-of-2");
        routes["POST /progress/srs/review/"] = 401;
        return adapter(config);
      };
      await expect(client.post("/progress/srs/review/", {})).rejects.toMatchObject({ response: { status: 401 } });
    }
    expect(sentAs).toEqual([`Bearer ${tokenOf(1, 1)}`, `Bearer ${tokenOf(1, 1)}`]);
    expect(nav.goTo).not.toHaveBeenCalled();
  });

  it("stores the rotated refresh token the refresh answer carries", async () => {
    routes["GET /users/me/"] = 401;
    routes["POST /users/token/refresh/"] = { status: 200, data: { access: "new", refresh: "r2" } };
    client.defaults.adapter = (config) =>
      config.headers.Authorization === "Bearer new"
        ? Promise.resolve({ status: 200, data: {}, headers: {}, config })
        : adapter(config);
    await client.get("/users/me/");
    expect(tokens()).toEqual(["new", "r2"]);
  });

  it("keeps the refresh token when the answer carries none", async () => {
    routes["GET /users/me/"] = 401;
    routes["POST /users/token/refresh/"] = { status: 200, data: { access: "new" } };
    client.defaults.adapter = (config) =>
      config.headers.Authorization === "Bearer new"
        ? Promise.resolve({ status: 200, data: {}, headers: {}, config })
        : adapter(config);
    await client.get("/users/me/");
    expect(tokens()).toEqual(["new", "r"]);
  });

  it("makes one refresh call for several requests refused at once, and retries them all", async () => {
    let refreshes = 0;
    axios.defaults.adapter = (config) => {
      refreshes += 1;
      return new Promise((resolve) =>
        setTimeout(() => resolve({ status: 200, data: { access: "new", refresh: "r2" }, headers: {}, config }), 20),
      );
    };
    const seen = [];
    client.defaults.adapter = (config) => {
      seen.push(`${config.url} ${config.headers.Authorization}`);
      return config.headers.Authorization === "Bearer new"
        ? Promise.resolve({ status: 200, data: config.url, headers: {}, config })
        : Promise.reject(
            new AxiosError("HTTP 401", AxiosError.ERR_BAD_RESPONSE, config, null, { status: 401, data: {}, headers: {}, config }),
          );
    };
    const answers = await Promise.all(["/a/", "/b/", "/c/"].map((url) => client.get(url)));
    expect(answers.map((r) => r.data)).toEqual(["/a/", "/b/", "/c/"]);
    expect(refreshes).toBe(1);
    expect(seen.filter((s) => s.endsWith("Bearer new")).sort()).toEqual(["/a/ Bearer new", "/b/ Bearer new", "/c/ Bearer new"]);
    expect(tokens()).toEqual(["new", "r2"]);
  });

  it("sends a retried POST again with the body it had", async () => {
    routes["POST /users/token/refresh/"] = { status: 200, data: { access: "new" } };
    const bodies = [];
    client.defaults.adapter = (config) => {
      bodies.push(config.data);
      return config.headers.Authorization === "Bearer new"
        ? Promise.resolve({ status: 201, data: {}, headers: {}, config })
        : refusedFor(config);
    };
    await client.post("/my-notes/", { title: "Il faut que" });
    expect(bodies.map((body) => JSON.parse(body))).toEqual([{ title: "Il faut que" }, { title: "Il faut que" }]);
  });

  it("refreshes again, with the rotated token, when the new access token expires too", async () => {
    const sent = [];
    axios.defaults.adapter = (config) => {
      sent.push(JSON.parse(config.data).refresh);
      const n = sent.length + 1;
      return Promise.resolve({ status: 200, data: { access: `a${n}`, refresh: `r${n}` }, headers: {}, config });
    };
    let good = "a2";
    client.defaults.adapter = (config) =>
      config.headers.Authorization === `Bearer ${good}`
        ? Promise.resolve({ status: 200, data: {}, headers: {}, config })
        : refusedFor(config);
    await client.get("/a/");
    good = "a3";
    await client.get("/b/");
    expect(sent).toEqual(["r", "r2"]);
    expect(tokens()).toEqual(["a3", "r3"]);
  });

  const refusedFor = (config) =>
    Promise.reject(
      new AxiosError("HTTP 401", AxiosError.ERR_BAD_RESPONSE, config, null, { status: 401, data: {}, headers: {}, config }),
    );

  it("gives every request sharing a refused refresh its own 401, and redirects once", async () => {
    let refreshes = 0;
    axios.defaults.adapter = (config) => {
      refreshes += 1;
      return new Promise((_, reject) =>
        setTimeout(() => reject(new AxiosError("HTTP 401", AxiosError.ERR_BAD_RESPONSE, config, null, { status: 401, data: {}, headers: {}, config })), 20),
      );
    };
    client.defaults.adapter = refusedFor;
    const errors = await Promise.all(["/a/", "/b/", "/c/"].map((url) => client.get(url).catch((e) => e)));
    expect(refreshes).toBe(1);
    expect(errors.map((e) => [e.response.status, e.config.url])).toEqual([[401, "/a/"], [401, "/b/"], [401, "/c/"]]);
    expect(nav.goTo).toHaveBeenCalledTimes(1);
    expect(tokens()).toEqual([null, null]);
  });

  // Another learner signs in on this tab while a refresh is still running.
  const signInElsewhereDuring = (answer) => {
    axios.defaults.adapter = (config) =>
      new Promise((resolve, reject) =>
        setTimeout(() => {
          localStorage.setItem("access_token", "other-access");
          localStorage.setItem("refresh_token", "other-refresh");
          const response = { status: answer.status, data: answer.data ?? {}, headers: {}, config };
          if (answer.status === 200) resolve(response);
          else reject(new AxiosError(`HTTP ${answer.status}`, AxiosError.ERR_BAD_RESPONSE, config, null, response));
        }, 5),
      );
  };

  it("does not write its tokens over another learner's who signed in meanwhile, nor retry as them", async () => {
    signInElsewhereDuring({ status: 200, data: { access: "new", refresh: "r2" } });
    const seen = [];
    client.defaults.adapter = (config) => {
      seen.push(config.headers.Authorization);
      return config.headers.Authorization === "Bearer old" ? refusedFor(config) : Promise.resolve({ status: 200, data: {}, headers: {}, config });
    };
    const err = await client.get("/users/me/").catch((e) => e);
    expect(err.response.status).toBe(401);
    expect(seen).toEqual(["Bearer old"]);
    expect(tokens()).toEqual(["other-access", "other-refresh"]);
    expect(nav.goTo).not.toHaveBeenCalled();
  });

  it("does not clear another learner's tokens when its refresh is refused", async () => {
    signInElsewhereDuring({ status: 401 });
    client.defaults.adapter = refusedFor;
    const err = await client.get("/users/me/").catch((e) => e);
    expect(err.response.status).toBe(401);
    expect(tokens()).toEqual(["other-access", "other-refresh"]);
    expect(nav.goTo).not.toHaveBeenCalled();
  });

  it("does not retry when the learner signed out while the refresh ran", async () => {
    axios.defaults.adapter = (config) =>
      new Promise((resolve) =>
        setTimeout(() => {
          localStorage.clear();
          resolve({ status: 200, data: { access: "new", refresh: "r2" }, headers: {}, config });
        }, 5),
      );
    client.defaults.adapter = refusedFor;
    const err = await client.get("/users/me/").catch((e) => e);
    expect(err.response.status).toBe(401);
    expect(tokens()).toEqual([null, null]);
  });

  it.each([[401], [500]])("keeps the tokens when the retried request fails with %i after a good refresh", async (status) => {
    routes["GET /users/me/"] = 401;
    routes["POST /users/token/refresh/"] = { status: 200, data: { access: "new" } };
    client.defaults.adapter = (config) =>
      config.headers.Authorization === "Bearer new" ? adapter({ ...config, url: `/retried-${status}` }) : adapter(config);
    routes[`GET /retried-${status}`] = status;
    const err = await client.get("/users/me/").catch((e) => e);
    expect(err.response.status).toBe(status);
    expect(tokens()).toEqual(["new", "r"]);
    expect(nav.goTo).not.toHaveBeenCalled();
    expect(calls.filter((c) => c === "POST /users/token/refresh/")).toHaveLength(1);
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
