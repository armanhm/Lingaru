import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import axios, { AxiosError } from "axios";
import en from "../../locales/en.json";

/*
 * The deletion worked and its answer was lost. The next try is refused, and the
 * real client then loads the sign-in page anew, which forgets all that is in
 * memory. Only the network and the page load itself are stand-ins here.
 */
const nav = vi.hoisted(() => ({ goTo: vi.fn() }));
vi.mock("../../api/navigate", () => ({ goTo: nav.goTo }));

import client from "../../api/client";
import ProtectedRoute from "../../components/ProtectedRoute";
import { DeleteAccount } from "../../components/settings/DeleteAccount";
import { AuthProvider } from "../../contexts/AuthContext";
import Login from "../Login";

const D = en.settings.deleteAccount;
const ME = { id: 7, username: "ada", has_password: true, is_staff: false, timezone: "Asia/Tokyo" };
const DOWNLOAD = { state: "idle", bytes: 0, start: () => {} };
const GONE = { status: 401, data: { detail: "User not found", code: "user_not_found" } };
const EXPIRED = { status: 401, data: { detail: "Token is invalid", code: "token_not_valid" } };

let routes;
function adapter(config) {
  const key = `${config.method.toUpperCase()} ${config.url.replace(/^\/api/, "")}`;
  const answers = routes[key];
  const answer = Array.isArray(answers) ? answers.shift() : answers;
  if (!answer) return Promise.reject(new AxiosError("Network Error", AxiosError.ERR_NETWORK, config));
  const response = { data: {}, headers: {}, config, statusText: "", ...answer };
  if (answer.status < 300) return Promise.resolve(response);
  return Promise.reject(new AxiosError(`HTTP ${answer.status}`, AxiosError.ERR_BAD_REQUEST, config, null, response));
}

/** A full page load: nothing that was in memory is left. */
function load(url) {
  cleanup();
  window.history.pushState({}, "", url);
  render(
    <AuthProvider>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/" element={<p>first page</p>} />
          <Route path="/settings/security" element={<ProtectedRoute><DeleteAccount download={DOWNLOAD} /></ProtectedRoute>} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  );
}

const notice = () => screen.queryByText(en.auth.accountDeleted);
const signInPage = () => screen.findByRole("button", { name: en.auth.openNotebook });

async function tryTwice(user) {
  load("/settings/security");
  await user.click(await screen.findByRole("button", { name: D.button }));
  await user.click(screen.getByRole("button", { name: D.next }));
  await user.type(screen.getByLabelText(en.settings.security.currentPassword), "my pass{Enter}");
  await screen.findByText(D.failed);
  await user.keyboard("{Enter}");
  await waitFor(() => expect(nav.goTo).toHaveBeenCalledTimes(1));
}

async function signIn(user) {
  routes["POST /users/login/"] = { status: 200, data: { access: "b", refresh: "rb" } };
  routes["GET /users/me/"] = { status: 200, data: { ...ME, id: 8, username: "ben" } };
  await user.type(screen.getByLabelText(en.auth.username), "ben");
  await user.type(screen.getByLabelText(en.auth.password), "pw{Enter}");
  await screen.findByText("first page");
}

describe("when the answer to the deletion was lost", () => {
  let saved;
  beforeEach(() => {
    saved = [axios.defaults.adapter, client.defaults.adapter];
    axios.defaults.adapter = adapter;
    client.defaults.adapter = adapter;
    nav.goTo.mockReset();
    localStorage.clear();
    sessionStorage.clear();
    localStorage.setItem("access_token", "a");
    localStorage.setItem("refresh_token", "r");
    routes = {
      "GET /users/me/": { status: 200, data: ME },
      "POST /users/me/delete/": [undefined, GONE],
      "POST /users/token/refresh/": { status: 401 },
    };
  });
  afterEach(() => {
    [axios.defaults.adapter, client.defaults.adapter] = saved;
    window.history.pushState({}, "", "/");
  });

  it("the sign-in page says once that the account is deleted, also after the page load", async () => {
    const user = userEvent.setup();
    await tryTwice(user);
    await signInPage(); // the old page shows it for a moment, until the new one is there
    expect(notice()).toBeInTheDocument();

    const [url] = nav.goTo.mock.calls[0];
    expect(url).toMatch(/^\/login\?next=/);
    load(url);
    await signInPage();
    expect(notice()).toBeInTheDocument();
    expect(screen.getByLabelText(en.auth.username)).toHaveAccessibleDescription(en.auth.accountDeleted);
    expect(localStorage.getItem("access_token")).toBeNull();
    expect(sessionStorage).toHaveLength(0);

    load(url);
    await signInPage();
    expect(notice()).toBeNull();
  });

  it("the next learner starts at home, not on the old account's page", async () => {
    const user = userEvent.setup();
    await tryTwice(user);
    load(nav.goTo.mock.calls[0][0]);
    await signIn(user);
  });

  it("says nothing of the kind when the session just ran out", async () => {
    routes["POST /users/me/delete/"] = [undefined, EXPIRED];
    const user = userEvent.setup();
    await tryTwice(user);
    load(nav.goTo.mock.calls[0][0]);
    await signInPage();
    expect(notice()).toBeNull();
  });

  it("a later learner on this tab is not told so when their session runs out", async () => {
    routes["POST /users/me/delete/"] = [{ status: 204 }];
    const user = userEvent.setup();
    load("/settings/security");
    await user.click(await screen.findByRole("button", { name: D.button }));
    await user.click(screen.getByRole("button", { name: D.next }));
    await user.type(screen.getByLabelText(en.settings.security.currentPassword), "my pass{Enter}");
    await signInPage();
    expect(notice()).toBeInTheDocument();
    await signIn(user);
    load("/login?next=%2Fread");
    await signInPage();
    expect(notice()).toBeNull();
  });

  it("nor one who signed in from another tab", async () => {
    const user = userEvent.setup();
    await tryTwice(user);
    localStorage.setItem("access_token", "b");
    localStorage.setItem("refresh_token", "rb");
    load("/settings/security");
    await screen.findByRole("button", { name: D.button });
    localStorage.clear();
    load("/login");
    await signInPage();
    expect(notice()).toBeNull();
  });
});
