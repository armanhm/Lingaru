import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/*
 * The pages outside the shell (sign in, register, an unknown path) show no
 * shell chrome, whoever is signed in: no glass menu, no header search, no
 * page sheet, and the root never takes the focus chrome. The providers are
 * stand-ins, signed in, as in App.routes.test.jsx.
 */

const { passthrough } = vi.hoisted(() => ({ passthrough: ({ children }) => children }));
const authValue = vi.hoisted(() => ({
  user: { username: "ada", mode: "general", target_language: "en" },
  loading: false,
  login: () => {},
  register: () => {},
  logout: () => {},
}));
vi.mock("../../contexts/AuthContext", () => ({
  AuthProvider: passthrough,
  useAuth: () => authValue,
}));
vi.mock("../../contexts/SkyContext", () => ({
  SkyProvider: passthrough,
  useSky: () => ({ phase: "day", weather: "clear", dark: false, theme: "sky", setTheme: vi.fn() }),
}));
vi.mock("../../contexts/LanguageContext", () => ({ LanguageProvider: passthrough, useLanguage: () => ({}) }));
vi.mock("../../contexts/ModeContext", () => ({ ModeProvider: passthrough, useMode: () => ({}) }));
vi.mock("../../contexts/ToastContext", () => ({ ToastProvider: passthrough, useToast: () => ({}) }));
vi.mock("../../components/OnboardingModal", () => ({ default: () => null }));

import App from "../../App";

beforeEach(() => {
  window.matchMedia = vi.fn((query) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});

describe("the public pages, outside the shell", () => {
  it.each(["/login", "/register", "/no-such-page"])("%s shows no shell chrome", (path) => {
    const { container } = render(
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole("main")).toHaveLength(1);
    expect(document.getElementById("main-content")).toBeNull();
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(container.querySelector("[data-menu-indicator], .page-sheet")).toBeNull();
    expect(document.documentElement.dataset.chrome).toBeUndefined();
  });
});
