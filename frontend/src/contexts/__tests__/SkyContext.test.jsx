import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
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

describe("sky body cache", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    at("2026-06-15T12:00:00Z");
    localStorage.clear();
    getSky.mockReset();
    auth.user = { username: "ada", city: "Lyon" };
  });
  afterEach(() => vi.useRealTimers());

  const keyFor = (d) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}|Lyon`;

  it("uses a stored body for today without fetching", () => {
    localStorage.setItem("sky-body", JSON.stringify({ key: keyFor(new Date()), data: body().data }));
    render(<SkyProvider><Probe /></SkyProvider>);
    expect(getSky).not.toHaveBeenCalled();
    expect(html.getAttribute("data-sky-weather")).toBe("rain");
  });

  it("ignores a stored body for another date and fetches", async () => {
    getSky.mockResolvedValue(body());
    localStorage.setItem("sky-body", JSON.stringify({ key: keyFor(new Date("2026-06-10T12:00:00Z")), data: body({ hourly: [{ at: "2026-06-15T00:00:00Z", code: 95 }] }).data }));
    render(<SkyProvider><Probe /></SkyProvider>);
    expect(html.getAttribute("data-sky-weather")).toBe("clear");
    await act(async () => {});
    expect(getSky).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem("sky-body")).key).toBe(keyFor(new Date()));
  });

  it("an override (the UI kit) pins the sky, fetches nothing and stores nothing", async () => {
    getSky.mockResolvedValue(body());
    const { rerender } = render(
      <SkyProvider override={{ phase: "evening", weather: "fog", theme: "sky" }}><Probe /></SkyProvider>,
    );
    await act(async () => {});
    expect(screen.getByTestId("state")).toHaveTextContent("evening fog false sky");
    expect(html.getAttribute("data-sky-phase")).toBe("evening");
    expect(html.getAttribute("data-sky-weather")).toBe("fog");
    expect(getSky).not.toHaveBeenCalled();

    rerender(<SkyProvider override={{ phase: "evening", weather: "snow", theme: "night" }}><Probe /></SkyProvider>);
    expect(screen.getByTestId("state")).toHaveTextContent("night snow true night");
    expect(html.classList.contains("dark")).toBe(true);
    expect(localStorage.getItem("theme")).toBeNull();
  });
});

describe("first-paint script in index.html", () => {
  const src = readFileSync(resolve(process.cwd(), "index.html"), "utf8").match(/<script>([\s\S]*?)<\/script>/)[1];
  const run = (theme, iso) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(iso));
    localStorage.clear();
    if (theme) localStorage.setItem("theme", theme);
    html.classList.remove("dark");
    html.removeAttribute("data-sky-phase");
    new Function(src)();
    vi.useRealTimers();
  };

  it.each([
    ["dark", "2026-06-15T10:00:00", true, "night"],
    ["night", "2026-06-15T10:00:00", true, "night"],
    ["day", "2026-06-15T23:00:00", false, "day"],
    ["sky", "2026-06-15T23:00:00", true, "night"],
    ["light", "2026-06-15T12:00:00", false, "day"],
    [null, "2026-06-15T12:00:00", false, "day"],
    [null, "2026-06-15T07:05:00", false, "dawn"],
  ])("theme %s at %s", (theme, iso, dark, phase) => {
    run(theme, iso);
    expect(html.classList.contains("dark")).toBe(dark);
    expect(html.getAttribute("data-sky-phase")).toBe(phase);
    expect(html.getAttribute("data-sky-weather")).toBe("clear");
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
