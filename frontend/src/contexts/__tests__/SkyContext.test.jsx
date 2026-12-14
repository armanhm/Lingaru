import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act } from "@testing-library/react";

const getSky = vi.hoisted(() => vi.fn());
vi.mock("../../api/core", () => ({ getSky }));
const auth = vi.hoisted(() => ({ user: { username: "ada", city: "Lyon" } }));
vi.mock("../AuthContext", () => ({ useAuth: () => auth }));

import { SkyProvider, useSky, applyInitialSky } from "../SkyContext";

function Probe() {
  const { phase, weather, dark, theme, setTheme } = useSky();
  return (
    <div>
      <p data-testid="state">{`${phase} ${weather} ${dark} ${theme}`}</p>
      <button onClick={() => setTheme("night")}>night</button>
      <button onClick={() => setTheme("day")}>day</button>
    </div>
  );
}

const html = document.documentElement;
const at = (iso) => vi.setSystemTime(new Date(iso));

function body(extra = {}) {
  return {
    data: {
      available: true,
      sunrise: "2026-06-15T04:00:00Z",
      sunset: "2026-06-15T20:00:00Z",
      polar: null,
      hourly: [{ at: "2026-06-15T00:00:00Z", code: 61 }],
      ...extra,
    },
  };
}

describe("SkyProvider", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    at("2026-06-15T12:00:00Z");
    localStorage.clear();
    html.removeAttribute("data-sky-phase");
    html.removeAttribute("data-sky-weather");
    html.classList.remove("dark");
    getSky.mockReset();
    auth.user = { username: "ada", city: "Lyon" };
  });
  afterEach(() => vi.useRealTimers());

  it("draws a time-only sky before the endpoint answers", () => {
    getSky.mockReturnValue(new Promise(() => {}));
    render(<SkyProvider><Probe /></SkyProvider>);
    expect(html.getAttribute("data-sky-phase")).toBeTruthy();
    expect(html.getAttribute("data-sky-weather")).toBe("clear");
  });

  it("refines with the endpoint", async () => {
    getSky.mockResolvedValue(body());
    render(<SkyProvider><Probe /></SkyProvider>);
    await act(async () => {});
    expect(html.getAttribute("data-sky-weather")).toBe("rain");
  });

  it("keeps the time-only sky when the endpoint fails", async () => {
    getSky.mockRejectedValue(new Error("down"));
    render(<SkyProvider><Probe /></SkyProvider>);
    await act(async () => {});
    expect(html.getAttribute("data-sky-phase")).toBeTruthy();
    expect(screen.getByTestId("state")).toHaveTextContent("clear");
  });

  it("night adds .dark and day removes it", async () => {
    getSky.mockReturnValue(new Promise(() => {}));
    render(<SkyProvider><Probe /></SkyProvider>);
    act(() => screen.getByText("night").click());
    expect(html.classList.contains("dark")).toBe(true);
    act(() => screen.getByText("day").click());
    expect(html.classList.contains("dark")).toBe(false);
  });

  it("theme night forces night; theme day forces day", () => {
    getSky.mockReturnValue(new Promise(() => {}));
    at("2026-06-15T23:30:00Z");
    render(<SkyProvider><Probe /></SkyProvider>);
    act(() => screen.getByText("day").click());
    expect(html.getAttribute("data-sky-phase")).toBe("day");
    expect(localStorage.getItem("theme")).toBe("day");
    act(() => screen.getByText("night").click());
    expect(html.getAttribute("data-sky-phase")).toBe("night");
    expect(localStorage.getItem("theme")).toBe("night");
  });

  it("migrates old theme values", () => {
    getSky.mockReturnValue(new Promise(() => {}));
    localStorage.setItem("theme", "dark");
    const { unmount } = render(<SkyProvider><Probe /></SkyProvider>);
    expect(screen.getByTestId("state")).toHaveTextContent("night");
    expect(localStorage.getItem("theme")).toBe("night");
    unmount();
    localStorage.setItem("theme", "light");
    render(<SkyProvider><Probe /></SkyProvider>);
    expect(screen.getByTestId("state")).toHaveTextContent("sky");
    expect(localStorage.getItem("theme")).toBe("sky");
  });

  it("re-checks every 10 minutes and fetches once per local date", async () => {
    getSky.mockResolvedValue(body());
    render(<SkyProvider><Probe /></SkyProvider>);
    await act(async () => {});
    expect(getSky).toHaveBeenCalledTimes(1);
    await act(async () => { vi.advanceTimersByTime(10 * 60 * 1000); });
    expect(getSky).toHaveBeenCalledTimes(1);
    // Phase follows the clock without a fetch: past sunset.
    at("2026-06-15T20:30:00Z");
    await act(async () => { vi.advanceTimersByTime(10 * 60 * 1000); });
    expect(getSky).toHaveBeenCalledTimes(1);
    expect(html.getAttribute("data-sky-phase")).toBe("night");
    // The next local date fetches again.
    at("2026-06-17T12:00:00Z");
    await act(async () => { vi.advanceTimersByTime(10 * 60 * 1000); });
    expect(getSky).toHaveBeenCalledTimes(2);
  });

  it("does not fetch without a signed-in learner", () => {
    auth.user = null;
    render(<SkyProvider><Probe /></SkyProvider>);
    expect(getSky).not.toHaveBeenCalled();
    expect(html.getAttribute("data-sky-phase")).toBeTruthy();
  });
});

describe("applyInitialSky", () => {
  beforeEach(() => {
    localStorage.clear();
    html.classList.remove("dark");
    html.removeAttribute("data-sky-phase");
  });

  it("sets the attributes and class before React renders", () => {
    localStorage.setItem("theme", "night");
    applyInitialSky();
    expect(html.getAttribute("data-sky-phase")).toBe("night");
    expect(html.getAttribute("data-sky-weather")).toBe("clear");
    expect(html.classList.contains("dark")).toBe(true);
  });
});
