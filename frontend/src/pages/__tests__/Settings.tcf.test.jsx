import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import en from "../../locales/en.json";

const refreshUser = vi.fn(() => Promise.resolve());
const authValue = {
  user: { username: "ada", email: "ada@example.com", target_language: "fr", tcf_target_nclc: null, tcf_exam_date: null },
  refreshUser,
};
const patch = vi.fn();

vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authValue }));
vi.mock("../../contexts/SkyContext", () => ({ useSky: () => ({ phase: "day", weather: "clear", dark: false, theme: "sky", setTheme: vi.fn() }) }));
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("../../api/client", () => ({
  default: { patch: (...a) => patch(...a), get: vi.fn(() => Promise.resolve({ data: {} })), put: vi.fn() },
}));

import Settings from "../Settings";

const renderPage = () =>
  render(
    <MemoryRouter>
      <Settings />
    </MemoryRouter>,
  );

describe("Settings TCF target", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    patch.mockResolvedValue({ data: {} });
    authValue.user = { username: "ada", email: "ada@example.com", target_language: "fr", tcf_target_nclc: null, tcf_exam_date: null };
  });

  it("saves a TCF target and date", async () => {
    const user = userEvent.setup();
    renderPage();
    const select = screen.getByLabelText(en.settings.tcf.target);
    expect(select).toHaveAccessibleDescription(en.settings.tcf.hint);
    expect(screen.getByRole("option", { name: "No TCF target" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "NCLC 4 (A2)" })).toBeInTheDocument();
    await user.selectOptions(select, "NCLC 7 (B2)");
    await user.type(screen.getByLabelText(en.settings.tcf.date), "2027-03-20");
    await user.click(screen.getByRole("button", { name: /save profile/i }));
    await waitFor(() => expect(patch).toHaveBeenCalled());
    expect(patch.mock.calls[0][1]).toMatchObject({ tcf_target_nclc: 7, tcf_exam_date: "2027-03-20" });
  });

  it("clears the target", async () => {
    authValue.user.tcf_target_nclc = 8;
    const user = userEvent.setup();
    renderPage();
    const select = screen.getByLabelText(en.settings.tcf.target);
    expect(select).toHaveValue("8");
    await user.selectOptions(select, "No TCF target");
    await user.click(screen.getByRole("button", { name: /save profile/i }));
    await waitFor(() => expect(patch).toHaveBeenCalled());
    expect(patch.mock.calls[0][1]).toMatchObject({ tcf_target_nclc: null, tcf_exam_date: null });
  });

  it("is hidden for English learners", () => {
    authValue.user.target_language = "en";
    renderPage();
    expect(screen.queryByLabelText(en.settings.tcf.target)).not.toBeInTheDocument();
  });
});
