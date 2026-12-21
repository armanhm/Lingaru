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
vi.mock("../../contexts/SkyContext", () => ({ useSky: () => ({ phase: "day", weather: "clear", dark: false, theme: "sky", setTheme: vi.fn() }) }));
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

  it("sends a cleared city after a city was saved", async () => {
    patch.mockResolvedValue({ data: { city: "Lyon, France" } });
    const user = userEvent.setup();
    renderPage();
    const field = screen.getByLabelText(en.settings.profile.city);
    await user.type(field, "lyon");
    await user.click(screen.getByRole("button", { name: /save profile/i }));
    await waitFor(() => expect(field).toHaveValue("Lyon, France"));
    patch.mockResolvedValue({ data: { city: "" } });
    await user.clear(field);
    await user.click(screen.getByRole("button", { name: /save profile/i }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(2));
    expect(patch.mock.calls[1][1]).toMatchObject({ city: "" });
  });

  it("sends Paris after the zone was changed from A to B", async () => {
    const user = userEvent.setup();
    renderPage();
    const select = screen.getByLabelText(en.settings.profile.timezone);
    await user.selectOptions(select, "Asia/Tokyo");
    await user.click(screen.getByRole("button", { name: /save profile/i }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    await user.selectOptions(select, "Europe/Paris");
    await user.click(screen.getByRole("button", { name: /save profile/i }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(2));
    expect(patch.mock.calls[1][1]).toMatchObject({ timezone: "Europe/Paris" });
  });

  it("sends Paris when detection already moved the server zone", async () => {
    const user = userEvent.setup();
    const { rerender } = renderPage();
    authValue.user = { ...authValue.user, timezone: "Asia/Tokyo" };
    rerender(<MemoryRouter><Settings /></MemoryRouter>);
    const select = screen.getByLabelText(en.settings.profile.timezone);
    await waitFor(() => expect(select).toHaveValue("Asia/Tokyo"));
    await user.selectOptions(select, "Europe/Paris");
    await user.click(screen.getByRole("button", { name: /save profile/i }));
    await waitFor(() => expect(patch).toHaveBeenCalled());
    expect(patch.mock.calls[0][1]).toMatchObject({ timezone: "Europe/Paris" });
    authValue.user = { ...authValue.user, timezone: "Europe/Paris" };
  });
});
