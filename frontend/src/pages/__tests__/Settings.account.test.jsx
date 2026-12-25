import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { zipBlob } from "../../test/wholeZip";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";

const get = vi.fn();
const post = vi.fn();
const accountDeleted = vi.fn();
const USER = { id: 7, username: "camille", email: "camille@example.com", target_language: "fr", has_password: true, is_staff: false };
const auth = { user: { ...USER }, refreshUser: vi.fn(() => Promise.resolve()), accountDeleted };

vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../../contexts/SkyContext", () => ({ useSky: () => ({ phase: "day", weather: "clear", dark: false, theme: "sky", setTheme: vi.fn() }) }));
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("../../api/client", () => ({
  default: { get: (...a) => get(...a), post: (...a) => post(...a), patch: vi.fn(), put: vi.fn() },
}));

import Settings from "../Settings";

const D = en.settings.deleteAccount;
const DATA = en.settings.data;
const renderSecurity = () =>
  render(
    <MemoryRouter initialEntries={["/settings/security"]}>
      <Routes><Route path="/settings/:section" element={<Settings />} /></Routes>
    </MemoryRouter>,
  );
const openDialog = async (user) => {
  await user.click(screen.getByRole("button", { name: D.button }));
  return screen.findByRole("dialog", { name: D.title });
};
const toConfirm = async (user) => {
  await openDialog(user);
  await user.click(screen.getByRole("button", { name: D.next }));
  return screen.findByRole("dialog", { name: D.confirmTitle });
};
const password = () => screen.getByLabelText(en.settings.security.currentPassword, { selector: "[role=dialog] input" });

let saved;
beforeEach(() => {
  vi.clearAllMocks();
  auth.user = { ...USER };
  saved = [];
  URL.createObjectURL = vi.fn(() => "blob:made");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function click() {
    saved.push([this.getAttribute("href"), this.download]);
  });
});
afterEach(() => vi.restoreAllMocks());

describe("Settings: your data", () => {
  it("saves the ZIP under the server's name and says so", async () => {
    let finish;
    get.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
    const user = userEvent.setup();
    renderSecurity();
    const group = screen.getByRole("region", { name: DATA.title });
    const button = within(group).getByRole("button", { name: DATA.button });
    await user.click(button);
    expect(within(group).getByRole("status")).toHaveTextContent(DATA.running);
    expect(button).toHaveFocus();

    const [url, config] = get.mock.calls.at(-1);
    expect(url).toBe("/users/me/export/");
    expect(config).toMatchObject({ params: { lang: "en" }, responseType: "blob" });
    act(() => config.onDownloadProgress({ loaded: 3.5 * 1024 * 1024 }));
    expect(within(group).getByText(/3\.5 MB/)).toHaveAttribute("aria-hidden", "true");

    await user.click(button); // a second press while it runs
    expect(get.mock.calls.filter(([u]) => u === "/users/me/export/")).toHaveLength(1);

    await act(async () => finish({ data: zipBlob(), headers: { "content-disposition": 'attachment; filename="lingaru-2026-12-25.zip"' } }));
    await waitFor(() => expect(within(group).getByRole("status")).toHaveTextContent(DATA.done));
    expect(saved).toEqual([["blob:made", "lingaru-2026-12-25.zip"]]);
  });

  it.each([[429, DATA.limited], [500, DATA.failed], [undefined, DATA.failed]])("a refusal (%s) is said calmly", async (status, text) => {
    get.mockRejectedValue(status ? { response: { status } } : new Error("network"));
    const user = userEvent.setup();
    renderSecurity();
    const group = screen.getByRole("region", { name: DATA.title });
    await user.click(within(group).getByRole("button", { name: DATA.button }));
    await waitFor(() => expect(within(group).getByRole("status")).toHaveTextContent(text));
    expect(saved).toEqual([]);
  });

  it("a ZIP that arrives cut off is not saved, and the next try can work", async () => {
    get.mockResolvedValueOnce({ data: zipBlob(1), headers: {} }).mockResolvedValueOnce({ data: zipBlob(), headers: {} });
    const user = userEvent.setup();
    renderSecurity();
    const group = screen.getByRole("region", { name: DATA.title });
    const button = within(group).getByRole("button", { name: DATA.button });
    await user.click(button);
    await waitFor(() => expect(within(group).getByRole("status")).toHaveTextContent(DATA.failed));
    expect(DATA.failed).toMatch(/no file was saved.*Try again/);
    expect(saved).toEqual([]);
    await user.click(button);
    await waitFor(() => expect(within(group).getByRole("status")).toHaveTextContent(DATA.done));
    expect(saved).toEqual([["blob:made", "lingaru.zip"]]);
  });
});

describe("Settings: delete my account", () => {
  it("first lists what goes and what stays, and offers a copy", async () => {
    const user = userEvent.setup();
    renderSecurity();
    const dialog = await openDialog(user);
    for (const text of [...Object.values(D.goes), ...Object.values(D.stays), D.copyFirst]) {
      expect(within(dialog).getByText(text)).toBeInTheDocument();
    }
    expect(within(dialog).getByRole("button", { name: DATA.button })).toBeInTheDocument();
    // The list has the focus, so the arrow keys scroll it on a small screen.
    expect(within(dialog).getByRole("group", { name: D.title })).toHaveFocus();
    expect(within(dialog).queryByLabelText(en.settings.security.currentPassword)).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it.each([["cut off", () => Promise.resolve({ data: zipBlob(1), headers: {} })], ["refused", () => Promise.reject({ response: { status: 429 } })]])(
    "after a download that was %s, the last step says that no copy was saved",
    async (_, answer) => {
      get.mockImplementation(answer);
      const user = userEvent.setup();
      renderSecurity();
      const dialog = await openDialog(user);
      await user.click(within(dialog).getByRole("button", { name: DATA.button }));
      await waitFor(() => expect(within(dialog).getByRole("status")).toHaveTextContent(/./));
      await waitFor(() => expect(screen.getByRole("button", { name: D.next })).toBeEnabled());
      expect(within(dialog).queryByText(DATA.done)).toBeNull();
      await user.click(screen.getByRole("button", { name: D.next }));
      expect(await screen.findByText(D.noCopy)).toBeInTheDocument();
    },
  );

  it("after a download that worked, or none, the last step does not mention it", async () => {
    get.mockResolvedValue({ data: zipBlob(), headers: {} });
    const user = userEvent.setup();
    renderSecurity();
    const dialog = await openDialog(user);
    await user.click(screen.getByRole("button", { name: D.next }));
    expect(screen.queryByText(D.noCopy)).toBeNull();
    await user.click(screen.getByRole("button", { name: en.common.back }));
    await user.click(within(dialog).getByRole("button", { name: DATA.button }));
    await within(dialog).findByText(DATA.done);
    await user.click(screen.getByRole("button", { name: D.next }));
    expect(screen.queryByText(D.noCopy)).toBeNull();
  });

  it("says that the text that was read aloud stays with its audio", () => {
    expect(en.settings.deleteAccount.stays.audio).toMatch(/audio.*text/i);
    expect(fr.settings.deleteAccount.stays.audio).toMatch(/audio.*texte lui-même/i);
  });

  it("cancel closes it, deletes nothing and gives the focus back", async () => {
    const user = userEvent.setup();
    renderSecurity();
    await openDialog(user);
    await user.click(screen.getByRole("button", { name: en.common.cancel }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("button", { name: D.button })).toHaveFocus();
    expect(post).not.toHaveBeenCalled();
  });

  it("deletes with the password, then the session is over", async () => {
    post.mockResolvedValue({ status: 204 });
    const user = userEvent.setup();
    renderSecurity();
    const dialog = await toConfirm(user);
    expect(within(dialog).getByText(D.noUndo)).toBeInTheDocument();
    expect(password()).toHaveFocus();
    await user.type(password(), "my pass{Enter}");
    expect(post).toHaveBeenCalledWith("/users/me/delete/", { password: "my pass" });
    await waitFor(() => expect(accountDeleted).toHaveBeenCalledTimes(1));
  });

  it("sends nothing without a password", async () => {
    const user = userEvent.setup();
    renderSecurity();
    await toConfirm(user);
    await user.click(screen.getByRole("button", { name: D.confirmButton }));
    expect(post).not.toHaveBeenCalled();
  });

  it("a wrong password is said beside the field, which gets the focus", async () => {
    post.mockRejectedValue({ response: { status: 400, data: { code: "wrong_password" } } });
    const user = userEvent.setup();
    renderSecurity();
    await toConfirm(user);
    await user.type(password(), "nope");
    await user.click(screen.getByRole("button", { name: D.confirmButton }));
    await waitFor(() => expect(password()).toHaveAccessibleDescription(D.wrongPassword));
    expect(password()).toBeInvalid();
    expect(password()).toHaveFocus();
    expect(accountDeleted).not.toHaveBeenCalled();
  });

  it.each([
    [{ status: 429, headers: { "retry-after": "1500" } }, "Try again in 25 minutes."],
    [{ status: 403, data: { code: "staff_account" } }, D.staff],
    [{ status: 502, data: "<html>" }, D.failed],
    [undefined, D.failed],
  ])("other refusals keep the account and say why", async (response, text) => {
    post.mockRejectedValue({ response });
    const user = userEvent.setup();
    renderSecurity();
    await toConfirm(user);
    await user.type(password(), "x{Enter}");
    expect(await screen.findByText(new RegExp(text.replace(/[.?]/g, "\\$&")))).toBeInTheDocument();
    expect(accountDeleted).not.toHaveBeenCalled();
  });

  it("when the answer was lost, the next try finds the account gone and says so", async () => {
    post.mockRejectedValueOnce(new Error("network")).mockRejectedValueOnce({ response: { status: 401, data: { code: "user_not_found" } } });
    const user = userEvent.setup();
    renderSecurity();
    await toConfirm(user);
    await user.type(password(), "x{Enter}");
    expect(await screen.findByText(D.failed)).toBeInTheDocument();
    expect(accountDeleted).not.toHaveBeenCalled();
    await user.keyboard("{Enter}");
    await waitFor(() => expect(accountDeleted).toHaveBeenCalledTimes(1));
  });

  it("a session that ran out is not taken for a deletion", async () => {
    post.mockRejectedValueOnce(new Error("network")).mockRejectedValueOnce({ response: { status: 401, data: { code: "token_not_valid" } } });
    const user = userEvent.setup();
    renderSecurity();
    await toConfirm(user);
    await user.type(password(), "x{Enter}");
    await screen.findByText(D.failed);
    await user.keyboard("{Enter}");
    await waitFor(() => expect(post).toHaveBeenCalledTimes(2));
    expect(await screen.findByText(D.failed)).toBeInTheDocument();
    expect(accountDeleted).not.toHaveBeenCalled();
  });

  it("cannot be closed or sent twice while it runs", async () => {
    post.mockImplementation(() => new Promise(() => {}));
    const user = userEvent.setup();
    renderSecurity();
    await toConfirm(user);
    await user.type(password(), "x{Enter}{Enter}");
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog", { name: D.confirmTitle })).toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("back goes to the list with the focus on Continue, and forgets the password", async () => {
    const user = userEvent.setup();
    renderSecurity();
    await toConfirm(user);
    await user.type(password(), "secret");
    await user.click(screen.getByRole("button", { name: en.common.back }));
    expect(screen.getByRole("button", { name: D.next })).toHaveFocus();
    await user.click(screen.getByRole("button", { name: D.next }));
    expect(password()).toHaveValue("");
  });

  it("an account without a password types its user name", async () => {
    auth.user = { ...USER, has_password: false };
    post.mockResolvedValue({ status: 204 });
    const user = userEvent.setup();
    renderSecurity();
    await toConfirm(user);
    await user.type(screen.getByLabelText(D.typeUsername.replace("{{username}}", "camille")), "camille{Enter}");
    expect(post).toHaveBeenCalledWith("/users/me/delete/", { username: "camille" });
  });

  it("a staff account is told, without a button", () => {
    auth.user = { ...USER, is_staff: true };
    renderSecurity();
    expect(screen.getByText(D.staff)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: D.button })).toBeNull();
  });
});

it("the texts are complete in both languages, without long dashes", () => {
  const flat = (o, at = "") => Object.entries(o).flatMap(([k, v]) => (typeof v === "string" ? [[at + k, v]] : flat(v, `${at}${k}.`)));
  for (const part of ["data", "deleteAccount"]) {
    const [a, b] = [flat(en.settings[part]), flat(fr.settings[part])];
    expect(a.map(([k]) => k)).toEqual(b.map(([k]) => k));
    for (const [, text] of [...a, ...b]) expect(text).not.toMatch(/[\u2013\u2014]/);
  }
});
