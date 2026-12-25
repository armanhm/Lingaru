import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import i18n from "../../i18n";

const client = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), post: vi.fn() }));
vi.mock("../../api/client", () => ({ default: client }));

import { AuthProvider } from "../../contexts/AuthContext";
import ProtectedRoute from "../ProtectedRoute";

/*
 * The real AuthProvider and ProtectedRoute together, with the server stubbed:
 * what the learner sees and can do when the session could not be restored
 * because the server was out of reach.
 */
const me = { data: { id: 1, username: "ada", timezone: "Asia/Tokyo" } };
const offline = () => Object.assign(new Error("Network Error"), { code: "ERR_NETWORK" });

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const renderApp = () =>
  render(
    <AuthProvider>
      <MemoryRouter initialEntries={["/practice"]}>
        <Routes>
          <Route path="/login" element={<p>login page</p>} />
          <Route path="*" element={<ProtectedRoute><p>private page</p></ProtectedRoute>} />
        </Routes>
      </MemoryRouter>
    </AuthProvider>,
  );

const notice = () => screen.findByRole("alert");
const retry = () => screen.getByRole("button", { name: "Retry" });

beforeEach(async () => {
  vi.clearAllMocks();
  client.get.mockReset();
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem("access_token", "a");
  localStorage.setItem("refresh_token", "r");
  localStorage.setItem("lingaru-tz-detected", "1");
  client.get.mockRejectedValueOnce(offline());
  await act(() => i18n.changeLanguage("en"));
});
afterEach(async () => {
  await act(() => i18n.changeLanguage("en"));
});

describe("the notice when the server could not be reached", () => {
  it("keeps the notice and the focus on Retry while it tries again", async () => {
    renderApp();
    await notice();
    const pending = deferred();
    client.get.mockReturnValueOnce(pending.promise);
    await userEvent.click(retry());
    expect(retry()).toHaveFocus();
    expect(retry()).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(retry());
    expect(client.get).toHaveBeenCalledTimes(2);

    await act(async () => pending.reject(offline()));
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(retry()).toHaveFocus();
    expect(retry()).not.toHaveAttribute("aria-disabled");
  });

  it("says politely that a retry failed, and clears that line when the next retry starts", async () => {
    renderApp();
    await notice();
    const status = screen.getByRole("status");
    expect(status).not.toHaveAttribute("aria-live");
    expect(status).toHaveTextContent("");

    client.get.mockRejectedValueOnce(offline());
    await userEvent.click(retry());
    expect(await screen.findByText("Still out of reach. Try again in a moment.")).toBe(screen.getByRole("status"));

    const pending = deferred();
    client.get.mockReturnValueOnce(pending.promise);
    await userEvent.click(retry());
    expect(screen.getByRole("status")).toHaveTextContent("");
    await act(async () => pending.reject(offline()));
    expect(screen.getByRole("status")).toHaveTextContent("Still out of reach. Try again in a moment.");
  });

  it("keeps the alert to the message alone, with the buttons and the status line beside it", async () => {
    renderApp();
    const alert = await notice();
    expect(alert.tagName).toBe("P");
    expect(alert).toHaveTextContent(/^Lingaru could not reach the server\. Your session is still open\.$/);
    expect(alert).not.toContainElement(retry());
    expect(alert).not.toContainElement(screen.getByRole("status"));
    expect(alert.parentElement).toContainElement(retry());
    expect(alert.parentElement).toContainElement(screen.getByRole("status"));
    expect(alert.parentElement).not.toHaveAttribute("role");
  });

  it("shows the page once a retry succeeds", async () => {
    renderApp();
    await notice();
    client.get.mockResolvedValueOnce(me);
    await userEvent.click(retry());
    expect(await screen.findByText("private page")).toBeInTheDocument();
  });

  it("tries again by itself when the device comes back online", async () => {
    renderApp();
    await notice();
    // The notice can be in the page a moment before the effect that listens for
    // "online" has run; act() runs it, also on a loaded CI runner.
    await act(async () => {});
    client.get.mockResolvedValueOnce(me);
    // The retry is a bare promise chain (no timer, no debounce), so act()
    // drains it and the page is there when it returns. Asserting right away,
    // instead of polling with findByText's 1 s budget, keeps a CPU stall on a
    // loaded CI runner from failing the test.
    await act(async () => fireEvent(window, new Event("online")));
    expect(client.get).toHaveBeenCalledTimes(2);
    expect(screen.getByText("private page")).toBeInTheDocument();
  });

  it("stops listening for the device coming back online once unmounted", async () => {
    const { unmount } = renderApp();
    await notice();
    unmount();
    await act(async () => fireEvent(window, new Event("online")));
    expect(client.get).toHaveBeenCalledTimes(1);
  });

  it("offers a way out: signing in with another account", async () => {
    renderApp();
    await notice();
    await userEvent.click(screen.getByRole("button", { name: "Sign in with another account" }));
    expect(await screen.findByText("login page")).toBeInTheDocument();
    expect(localStorage.getItem("access_token")).toBeNull();
    expect(localStorage.getItem("refresh_token")).toBeNull();
  });

  it("speaks French, with tu", async () => {
    await act(() => i18n.changeLanguage("fr"));
    renderApp();
    await notice();
    expect(screen.getByRole("button", { name: "Te connecter avec un autre compte" })).toBeInTheDocument();
    client.get.mockRejectedValueOnce(offline());
    await userEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByText("Le serveur est toujours injoignable. Réessaie dans un instant.")).toBeInTheDocument();
  });
});
