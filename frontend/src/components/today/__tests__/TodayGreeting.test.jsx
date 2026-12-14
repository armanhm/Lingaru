import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import i18n from "../../../i18n";

const getSky = vi.hoisted(() => vi.fn());
vi.mock("../../../api/core", () => ({ getSky }));
const auth = vi.hoisted(() => ({ user: { username: "camille", first_name: "Camille", city: "" }, loading: false }));
vi.mock("../../../contexts/AuthContext", () => ({ useAuth: () => auth }));

import { SkyProvider } from "../../../contexts/SkyContext";
import { TodayGreeting } from "../TodayGreeting";

// The real provider with no city: the fallback sun times (07:00 and 19:00) make
// 13:00 day and 23:00 night, whatever look the learner pinned.
describe("TodayGreeting under a pinned sky", () => {
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    localStorage.clear();
    getSky.mockReset();
    getSky.mockReturnValue(new Promise(() => {}));
    await i18n.changeLanguage("en");
  });
  afterEach(() => vi.useRealTimers());

  it.each([
    ["night", 13, "Good afternoon, Camille"],
    ["day", 13, "Good afternoon, Camille"],
    ["night", 23, "Good evening, Camille"],
    ["day", 23, "Good evening, Camille"],
  ])("Always %s at %i:00 greets by the real time", (theme, hour, greeting) => {
    vi.setSystemTime(new Date(2026, 11, 14, hour, 0));
    localStorage.setItem("theme", theme);
    render(
      <SkyProvider>
        <TodayGreeting />
      </SkyProvider>,
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(greeting);
  });
});
