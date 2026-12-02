import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import en from "../../locales/en.json";

const showToast = vi.fn();
const refreshUser = vi.fn(() => Promise.resolve());
const authValue = {
  user: { username: "ada", email: "ada@example.com", target_language: "fr", city: "", timezone: "Europe/Paris" },
  refreshUser,
};
const patch = vi.fn();

vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authValue }));
vi.mock("../../contexts/ThemeContext", () => ({ useTheme: () => ({ dark: false, toggle: vi.fn() }) }));
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => ({ showToast }) }));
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

describe("Settings city and timezone", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    patch.mockResolvedValue({ data: {} });
  });

  it("saves the city and shows the name the server kept", async () => {
    patch.mockResolvedValue({ data: { city: "Lyon, Auvergne-Rhône-Alpes, France" } });
    const user = userEvent.setup();
    renderPage();
    const field = screen.getByLabelText(en.settings.profile.city);
    await user.type(field, "lyon");
    await user.click(screen.getByRole("button", { name: /save profile/i }));
    await waitFor(() => expect(patch).toHaveBeenCalled());
    expect(patch.mock.calls[0][1]).toMatchObject({ city: "lyon" });
    await waitFor(() => expect(field).toHaveValue("Lyon, Auvergne-Rhône-Alpes, France"));
  });

  it("shows city not found", async () => {
    patch.mockRejectedValue({ response: { status: 400, data: { city: ["City not found."] } } });
    const user = userEvent.setup();
    renderPage();
    await user.type(screen.getByLabelText(en.settings.profile.city), "zzzz");
    await user.click(screen.getByRole("button", { name: /save profile/i }));
    expect(await screen.findByText(en.settings.profile.cityNotFound)).toBeInTheDocument();
  });

  it("saves the timezone", async () => {
    const user = userEvent.setup();
    renderPage();
    const select = screen.getByLabelText(en.settings.profile.timezone);
    expect(select).toHaveValue("Europe/Paris");
    await user.selectOptions(select, "Asia/Tokyo");
    await user.click(screen.getByRole("button", { name: /save profile/i }));
    await waitFor(() => expect(patch).toHaveBeenCalled());
    expect(patch.mock.calls[0][1]).toMatchObject({ timezone: "Asia/Tokyo" });
  });
});
