import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import { publicRoute } from "../../test/routeTable";

const auth = vi.hoisted(() => ({ register: vi.fn() }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));

import Register from "../Register";

const EMOJI = /\p{Extended_Pictographic}/u;

const renderRegister = () =>
  render(
    <MemoryRouter>
      <Register />
    </MemoryRouter>,
  );

async function fill({ password = "secret-123", confirm = "secret-123" } = {}) {
  await userEvent.type(screen.getByLabelText("Username"), "camille");
  await userEvent.type(screen.getByLabelText("Email"), "camille@example.com");
  await userEvent.type(screen.getByLabelText(/^Password/), password);
  await userEvent.type(screen.getByLabelText("Confirm password"), confirm);
}

beforeEach(async () => {
  auth.register.mockReset();
  await act(() => i18n.changeLanguage("en"));
});

describe("Register, one glass panel on the sky in focus", () => {
  it("declares the sky in focus at its route, outside the shell", () => {
    expect(publicRoute("/register")).toEqual({ element: "<Surface sky focus><Register /></Surface>" });
  });

  it("is one glass panel headed 'Start a notebook', with no canvas fill", () => {
    const { container } = renderRegister();
    expect(container.querySelectorAll("[data-settings-group]")).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 2, name: "Start a notebook" })).toBeInTheDocument();
    expect(container.querySelector(".bg-canvas, [class*='md:bg-canvas']")).toBeNull();
  });

  it("has four labelled fields with the right autocomplete values and no emoji", () => {
    const { container } = renderRegister();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByLabelText("Username")).toHaveAttribute("autocomplete", "username");
    expect(screen.getByLabelText("Email")).toHaveAttribute("autocomplete", "email");
    expect(screen.getByLabelText(/^Password/)).toHaveAttribute("autocomplete", "new-password");
    expect(screen.getByLabelText(/^Password/)).toHaveAttribute("minlength", "8");
    expect(screen.getByLabelText("Confirm password")).toHaveAttribute("autocomplete", "new-password");
    expect(screen.getByRole("link", { name: "Open it" })).toHaveAttribute("href", "/login");
    expect(container.textContent).not.toMatch(EMOJI);
    expect(document.title).toBe("Start a notebook · Lingaru");
  });

  it("refuses mismatched passwords with the existing message, without calling the API", async () => {
    const { container } = renderRegister();
    await fill({ confirm: "different-1" });
    await userEvent.click(screen.getByRole("button", { name: "Start my notebook" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Passwords do not match.");
    expect(alert.closest("[data-settings-group]")).not.toBeNull();
    expect(screen.getByLabelText("Confirm password")).toHaveAttribute("aria-invalid", "true");
    expect(container.querySelector(".animate-shake")).toBeNull();
    expect(auth.register).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/^Password/)).toHaveFocus();

    await userEvent.click(screen.getByRole("button", { name: "Start my notebook" }));
    const again = await screen.findByRole("alert");
    expect(again).toHaveTextContent("Passwords do not match.");
    expect(again).not.toBe(alert);
  });

  it("shows the server's field messages", async () => {
    auth.register.mockRejectedValue({ response: { data: { username: ["This username is taken."] } } });
    renderRegister();
    await fill();
    await userEvent.click(screen.getByRole("button", { name: "Start my notebook" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This username is taken.");
    expect(screen.getByLabelText("Username")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByLabelText("Email")).not.toHaveAttribute("aria-invalid");
  });

  it.each([
    ["a plain-text body", "Service unavailable"],
    ["an HTML error page (a proxy's 502)", "<html><head><title>502 Bad Gateway</title></head><body>nginx</body></html>"],
    ["an empty object", {}],
  ])("falls back to the generic message for %s", async (_what, data) => {
    auth.register.mockRejectedValue({ response: { status: 502, data } });
    renderRegister();
    await fill();
    await userEvent.click(screen.getByRole("button", { name: "Start my notebook" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Registration failed. Please try again.");
    expect(alert).not.toHaveTextContent("Bad Gateway");
    expect(screen.getByLabelText("Username")).not.toHaveAttribute("aria-invalid");
  });

  it("shows the pending-approval screen in the same panel after a successful registration", async () => {
    auth.register.mockResolvedValue({ username: "camille", email: "camille@example.com" });
    renderRegister();
    await fill();
    await userEvent.click(screen.getByRole("button", { name: "Start my notebook" }));
    expect(auth.register).toHaveBeenCalledWith("camille", "camille@example.com", "secret-123", "secret-123");
    expect(await screen.findByRole("heading", { level: 2, name: "Waiting for approval" })).toBeInTheDocument();
    expect(screen.getByText(/camille has been created/)).toBeInTheDocument();
    expect(screen.getByText(/camille@example\.com/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to sign in" })).toHaveAttribute("href", "/login");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.queryByLabelText("Username")).toBeNull();
    expect(document.title).toBe("Waiting for approval · Lingaru");
  });
});
