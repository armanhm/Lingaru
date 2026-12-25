import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import { publicRoute } from "../../test/routeTable";

const auth = vi.hoisted(() => ({ login: vi.fn() }));
const nav = vi.hoisted(() => ({ navigate: vi.fn() }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("react-router-dom", async (orig) => ({
  ...(await orig()),
  useNavigate: () => nav.navigate,
}));

import Login from "../Login";

const EMOJI = /\p{Extended_Pictographic}/u;

const renderLogin = (entry = "/login") =>
  render(
    <MemoryRouter initialEntries={[entry]}>
      <Login />
    </MemoryRouter>,
  );

beforeEach(async () => {
  auth.login.mockReset();
  auth.deleted = false;
  nav.navigate.mockReset();
  await act(() => i18n.changeLanguage("en"));
});
afterEach(async () => {
  await act(() => i18n.changeLanguage("en"));
});

describe("Login, one glass panel on the sky in focus", () => {
  it("declares the sky in focus at its route, outside the shell", () => {
    expect(publicRoute("/login")).toEqual({ element: "<Surface sky focus><Login /></Surface>" });
  });

  it("is one glass panel headed 'Sign in', with no canvas fill", () => {
    const { container } = renderLogin();
    expect(container.querySelectorAll("[data-settings-group]")).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 2, name: "Sign in" })).toBeInTheDocument();
    expect(container.querySelector(".bg-canvas, [class*='md:bg-canvas']")).toBeNull();
  });

  it("has the wordmark as its one h1, the tagline and no emoji", () => {
    const { container } = renderLogin();
    const h1s = screen.getAllByRole("heading", { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent("Lingaru");
    expect(screen.getByText("Your language notebook.")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(EMOJI);
    expect(document.title).toBe("Sign in · Lingaru");
  });

  it("finds its fields by label, with the right autocomplete values", () => {
    renderLogin();
    const user = screen.getByLabelText("Username");
    expect(user).toHaveAttribute("autocomplete", "username");
    expect(user).toHaveAttribute("autocapitalize", "none");
    expect(user).toHaveAttribute("spellcheck", "false");
    expect(screen.getByLabelText("Password")).toHaveAttribute("autocomplete", "current-password");
    expect(screen.getByRole("link", { name: "Start a notebook" })).toHaveAttribute("href", "/register");
  });

  it("signs in with the typed values and goes home", async () => {
    auth.login.mockResolvedValue({});
    renderLogin();
    await userEvent.type(screen.getByLabelText("Username"), "camille");
    await userEvent.type(screen.getByLabelText("Password"), "secret-123");
    await userEvent.click(screen.getByRole("button", { name: "Open my notebook" }));
    expect(auth.login).toHaveBeenCalledWith("camille", "secret-123");
    expect(nav.navigate).toHaveBeenCalledWith("/", { replace: true });
  });

  const signInAt = async (entry) => {
    auth.login.mockResolvedValue({});
    renderLogin(entry);
    await userEvent.type(screen.getByLabelText("Username"), "camille");
    await userEvent.type(screen.getByLabelText("Password"), "secret-123");
    await userEvent.click(screen.getByRole("button", { name: "Open my notebook" }));
  };

  const signInFrom = (from, search = "") => signInAt({ pathname: "/login", search, state: { from } });

  it("returns to the page the learner asked for", async () => {
    await signInFrom({ pathname: "/practice/exam/listening", search: "?part=2", hash: "" });
    expect(nav.navigate).toHaveBeenCalledWith("/practice/exam/listening?part=2", { replace: true });
  });

  it("goes home when the page asked for is not a same-app path", async () => {
    await signInFrom({ pathname: "//example.com/x" });
    expect(nav.navigate).toHaveBeenCalledWith("/", { replace: true });
  });

  it("returns to the page named in ?next after a forced sign-out", async () => {
    await signInAt("/login?next=%2Fpractice%2Fexam%2Flistening%3Fpart%3D2%23q3");
    expect(nav.navigate).toHaveBeenCalledWith("/practice/exam/listening?part=2#q3", { replace: true });
  });

  it("prefers the router state over ?next", async () => {
    await signInFrom({ pathname: "/read" }, "?next=%2Fpractice");
    expect(nav.navigate).toHaveBeenCalledWith("/read", { replace: true });
  });

  it("goes home when ?next is not a same-app path", async () => {
    await signInAt("/login?next=%2F%2Fexample.com");
    expect(nav.navigate).toHaveBeenCalledWith("/", { replace: true });
  });

  it("shows the server's detail inside the label, as one alert, without shaking", async () => {
    auth.login.mockRejectedValue({ response: { data: { detail: "Account pending approval." } } });
    const { container } = renderLogin();
    await userEvent.type(screen.getByLabelText("Username"), "camille");
    await userEvent.type(screen.getByLabelText("Password"), "nope");
    await userEvent.click(screen.getByRole("button", { name: "Open my notebook" }));
    const alerts = await screen.findAllByRole("alert");
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toHaveTextContent("Account pending approval.");
    expect(alerts[0].closest("[data-settings-group]")).not.toBeNull();
    expect(container.querySelector(".animate-shake")).toBeNull();
    expect(screen.getByLabelText("Password")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Password")).toHaveAccessibleDescription("Account pending approval.");
    expect(nav.navigate).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Username")).toHaveFocus();

    await userEvent.click(screen.getByRole("button", { name: "Open my notebook" }));
    const again = await screen.findByRole("alert");
    expect(again).toHaveTextContent("Account pending approval.");
    expect(again).not.toBe(alerts[0]);
  });

  it("falls back to a generic message when the server says nothing", async () => {
    auth.login.mockRejectedValue(new Error("network"));
    renderLogin();
    await userEvent.type(screen.getByLabelText("Username"), "camille");
    await userEvent.type(screen.getByLabelText("Password"), "nope");
    await userEvent.click(screen.getByRole("button", { name: "Open my notebook" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Invalid username or password.");
  });

  const submitWith = async (data) => {
    auth.login.mockRejectedValue({ response: { status: 502, data } });
    renderLogin();
    await userEvent.type(screen.getByLabelText("Username"), "camille");
    await userEvent.type(screen.getByLabelText("Password"), "nope");
    await userEvent.click(screen.getByRole("button", { name: "Open my notebook" }));
    return screen.findByRole("alert");
  };

  it("shows a short plain-text error body as it is", async () => {
    expect(await submitWith("Too many attempts, try later.")).toHaveTextContent("Too many attempts, try later.");
  });

  it("falls back to the generic message for an HTML error page (a proxy's 502)", async () => {
    const alert = await submitWith(
      "<html>\r\n<head><title>502 Bad Gateway</title></head>\r\n<body><center><h1>502 Bad Gateway</h1></center></body></html>",
    );
    expect(alert).toHaveTextContent("Invalid username or password.");
    expect(alert).not.toHaveTextContent("Bad Gateway");
  });

  it("speaks French when the interface is in French", async () => {
    await act(() => i18n.changeLanguage("fr"));
    renderLogin();
    expect(screen.getByRole("button", { name: "Ouvrir mon cahier" })).toBeInTheDocument();
    expect(screen.getByText("Ton cahier de langues.")).toBeInTheDocument();
  });
});

describe("Login after an account was deleted", () => {
  it("says so, read out with the field that has the focus", () => {
    auth.deleted = true;
    renderLogin();
    expect(screen.getByLabelText("Username")).toHaveFocus();
    expect(screen.getByLabelText("Username")).toHaveAccessibleDescription(/account and your data are deleted/);
  });

  it("says nothing otherwise", () => {
    renderLogin();
    expect(screen.queryByText(/are deleted/)).toBeNull();
  });

  it("the next learner starts at home, not on the old account's page", async () => {
    auth.deleted = true;
    auth.login.mockResolvedValue({});
    const user = userEvent.setup();
    renderLogin({ pathname: "/login", state: { from: "/settings/security" } });
    await user.type(screen.getByLabelText("Username"), "ben");
    await user.type(screen.getByLabelText("Password"), "pw");
    await user.click(screen.getByRole("button", { name: "Open my notebook" }));
    expect(nav.navigate).toHaveBeenCalledWith("/", { replace: true });
  });
});
