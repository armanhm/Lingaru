import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { render, screen, act } from "@testing-library/react";

const getSky = vi.hoisted(() => vi.fn());
vi.mock("../../api/core", () => ({ getSky }));
const auth = vi.hoisted(() => ({ user: { username: "ada", city: "Lyon" } }));
vi.mock("../AuthContext", () => ({ useAuth: () => auth }));

import { SkyProvider, useSky, applyInitialSky } from "../SkyContext";
import { skyFor } from "../../lib/sky";
import { THEMES } from "../../design/themes";

// The themes of one colour, and the painted ones.
const FIXED = THEMES.filter((t) => t.fixed && !t.scene);
const SCENES = THEMES.filter((t) => t.scene).map((t) => t.id);

function Probe() {
  const { phase, livePhase, weather, dark, theme, setTheme, sceneTime, setSceneTime } = useSky();
  return (
    <div>
      <p data-testid="state">{`${phase} ${weather} ${dark} ${theme}`}</p>
      <p data-testid="live">{`live ${livePhase}`}</p>
      <p data-testid="time">{sceneTime}</p>
      {["auto", "day", "night", "noon"].map((time) => (
        <button key={time} onClick={() => setSceneTime(time)}>{`picture ${time}`}</button>
      ))}
      <button onClick={() => setTheme("mountains")}>mountains</button>
      <button onClick={() => setTheme("night")}>night</button>
      <button onClick={() => setTheme("day")}>day</button>
      <button onClick={() => setTheme("forest")}>forest</button>
      <button onClick={() => setTheme("garden")}>garden</button>
      <button onClick={() => setTheme("purple")}>purple</button>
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
    delete auth.loading;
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

// A body whose sun set at 12:00 local time: at 13:00 the city is in its night,
// while the no-city fallback (19:00 sunset) would still say day. Built from local
// times so the test reads the same in any time zone.
const local = (h, m = 0) => new Date(2026, 11, 14, h, m);
const earlyDark = (code = 71) => ({
  available: true,
  sunrise: local(4).toISOString(),
  sunset: local(12).toISOString(),
  polar: null,
  hourly: [{ at: local(0).toISOString(), code }],
});
const todayKey = (city = "Lyon") => {
  const d = local(12);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}|${city}`;
};
const cacheToday = (data = earlyDark(), city = "Lyon") =>
  localStorage.setItem("sky-body", JSON.stringify({ key: todayKey(city), data }));

// The body of `days` ago, whose sun set at 12:00 that day.
const older = (days, data = earlyDark()) => {
  const back = (iso) => {
    const d = new Date(iso);
    d.setDate(d.getDate() - days);
    return d;
  };
  const d = back(local(12));
  return {
    key: `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}|Lyon`,
    data: { ...data, sunrise: data.sunrise && back(data.sunrise).toISOString(), sunset: data.sunset && back(data.sunset).toISOString() },
  };
};
const cacheOlder = (days, data) => localStorage.setItem("sky-body", JSON.stringify(older(days, data)));

describe("first paint with a cached body, before the learner loads", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    vi.setSystemTime(local(13));
    localStorage.clear();
    html.removeAttribute("data-sky-phase");
    html.removeAttribute("data-sky-weather");
    html.classList.remove("dark");
    getSky.mockReset();
    getSky.mockReturnValue(new Promise(() => {}));
  });
  afterEach(() => {
    vi.useRealTimers();
    auth.user = { username: "ada", city: "Lyon" };
    delete auth.loading;
  });

  it("paints the cached phase from the first frame and does not switch when the learner loads", async () => {
    localStorage.setItem("access_token", "t");
    cacheToday();
    auth.user = null;
    auth.loading = true;
    const seen = [];
    const record = () => seen.push(`${html.getAttribute("data-sky-phase")} ${html.getAttribute("data-sky-weather")}`);
    applyInitialSky();
    record();
    const { rerender } = render(<SkyProvider><Probe /></SkyProvider>);
    record();
    auth.user = { username: "ada", city: "Lyon" };
    auth.loading = false;
    rerender(<SkyProvider><Probe /></SkyProvider>);
    await act(async () => {});
    record();
    expect(seen).toEqual(["night snow", "night snow", "night snow"]);
    expect(html.classList.contains("dark")).toBe(true);
    expect(getSky).not.toHaveBeenCalled();
  });

  it("refetches once the learner loads with another city", async () => {
    localStorage.setItem("access_token", "t");
    cacheToday(earlyDark(), "Lyon");
    auth.user = null;
    auth.loading = true;
    const { rerender } = render(<SkyProvider><Probe /></SkyProvider>);
    expect(html.getAttribute("data-sky-phase")).toBe("night");
    getSky.mockResolvedValue({ data: { ...earlyDark(3), sunset: local(18).toISOString() } });
    auth.user = { username: "ada", city: "Nice" };
    auth.loading = false;
    rerender(<SkyProvider><Probe /></SkyProvider>);
    await act(async () => {});
    expect(getSky).toHaveBeenCalledTimes(1);
    expect(html.getAttribute("data-sky-phase")).toBe("day");
    expect(html.getAttribute("data-sky-weather")).toBe("cloudy");
  });

  it("a signed-out visitor never gets the previous learner's sky", () => {
    cacheToday();
    auth.user = null;
    auth.loading = true; // the provider's first render, before AuthProvider sees no token
    applyInitialSky();
    expect(html.getAttribute("data-sky-phase")).toBe("day");
    render(<SkyProvider><Probe /></SkyProvider>);
    expect(html.getAttribute("data-sky-phase")).toBe("day");
    expect(html.getAttribute("data-sky-weather")).toBe("clear");
  });

  // Until today's body is there, the sun of the last one: a sunset at 12:00 is far
  // from the 19:00 of everyone. Its weather was that day's.
  it("the sun of an older body stands in, moved to today, without its weather", async () => {
    localStorage.setItem("access_token", "t");
    cacheOlder(3);
    auth.user = null;
    auth.loading = true;
    applyInitialSky();
    const look = () => `${html.getAttribute("data-sky-phase")} ${html.getAttribute("data-sky-weather")}`;
    expect(look()).toBe("night clear");
    const { rerender } = render(<SkyProvider><Probe /></SkyProvider>);
    expect(look()).toBe("night clear");
    let answer;
    getSky.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    auth.user = { username: "ada", city: "Lyon" };
    auth.loading = false;
    rerender(<SkyProvider><Probe /></SkyProvider>);
    expect(getSky).toHaveBeenCalledTimes(1);
    expect(look()).toBe("night clear");
    await act(async () => answer({ data: earlyDark() }));
    expect(look()).toBe("night snow");
  });

  it("an older body does not stand in for a visitor, or for a learner in another city", () => {
    cacheOlder(1);
    auth.user = null;
    auth.loading = true;
    applyInitialSky();
    expect(html.getAttribute("data-sky-phase")).toBe("day");
    const { unmount } = render(<SkyProvider><Probe /></SkyProvider>);
    expect(html.getAttribute("data-sky-phase")).toBe("day");
    unmount();
    auth.user = { username: "ada", city: "Nice" };
    auth.loading = false;
    render(<SkyProvider><Probe /></SkyProvider>);
    expect(html.getAttribute("data-sky-phase")).toBe("day");
  });
});

describe("live phase", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    localStorage.clear();
    getSky.mockReset();
    getSky.mockReturnValue(new Promise(() => {}));
    auth.user = { username: "ada", city: "Lyon" };
  });
  afterEach(() => vi.useRealTimers());

  it.each([
    ["night", 13, "night", "day"],
    ["day", 23, "day", "night"],
    ["sky", 13, "day", "day"],
  ])("theme %s at %i:00 pins the look but not the live phase", (theme, hour, phase, live) => {
    vi.setSystemTime(local(hour));
    localStorage.setItem("theme", theme);
    render(<SkyProvider><Probe /></SkyProvider>);
    expect(screen.getByTestId("state")).toHaveTextContent(new RegExp(`^${phase} `));
    expect(screen.getByTestId("live")).toHaveTextContent(`live ${live}`);
  });

  it("the kit's hand-picked phase is the live phase", () => {
    render(<SkyProvider override={{ phase: "evening", weather: "fog", theme: "day" }}><Probe /></SkyProvider>);
    expect(screen.getByTestId("live")).toHaveTextContent("live evening");
  });
});

describe("the themes of one colour", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    localStorage.clear();
    getSky.mockReset();
    getSky.mockReturnValue(new Promise(() => {}));
    auth.user = { username: "ada", city: "Lyon" };
  });
  afterEach(() => vi.useRealTimers());

  it("lists the seven", () => {
    expect(FIXED.map((t) => t.id)).toEqual(["afternoon", "garden", "lilac", "mist", "charcoal", "black", "forest"]);
  });

  // The same at any hour, in snow or not; the greeting's phase stays the real one.
  it.each(FIXED.map((t) => [t.id, t.mode]))("%s keeps its colour whatever the hour and the weather", (id, mode) => {
    for (const [hour, live] of [[9, "day"], [23, "night"]]) {
      vi.setSystemTime(local(hour));
      localStorage.setItem("theme", id);
      cacheToday();
      const { unmount } = render(<SkyProvider><Probe /></SkyProvider>);
      expect(screen.getByTestId("state")).toHaveTextContent(`${id} clear ${mode === "dark"} ${id}`);
      expect(screen.getByTestId("live")).toHaveTextContent(`live ${live}`);
      expect(html.getAttribute("data-sky-phase")).toBe(id);
      expect(html.getAttribute("data-sky-weather")).toBe("clear");
      expect(html.classList.contains("dark")).toBe(mode === "dark");
      expect(localStorage.getItem("theme")).toBe(id);
      unmount();
    }
  });

  it("a choice applies at once and stays on the device; an unknown one is refused", () => {
    vi.setSystemTime(local(9));
    render(<SkyProvider><Probe /></SkyProvider>);
    act(() => screen.getByText("forest").click());
    expect(html.getAttribute("data-sky-phase")).toBe("forest");
    expect(html.classList.contains("dark")).toBe(true);
    act(() => screen.getByText("garden").click());
    expect(html.getAttribute("data-sky-phase")).toBe("garden");
    expect(html.classList.contains("dark")).toBe(false);
    expect(localStorage.getItem("theme")).toBe("garden");
    act(() => screen.getByText("purple").click());
    expect(localStorage.getItem("theme")).toBe("garden");
  });

  it.each(["purple", "toString", "constructor", ""])("an unknown stored value (%s) follows the sky", (stored) => {
    vi.setSystemTime(local(13));
    localStorage.setItem("theme", stored);
    render(<SkyProvider><Probe /></SkyProvider>);
    expect(screen.getByTestId("state")).toHaveTextContent("day clear false sky");
    expect(localStorage.getItem("theme")).toBe("sky");
  });

  it("the kit's theme wins over its phase and weather", () => {
    render(<SkyProvider override={{ phase: "night", weather: "snow", theme: "lilac" }}><Probe /></SkyProvider>);
    expect(screen.getByTestId("state")).toHaveTextContent("lilac clear false lilac");
    expect(screen.getByTestId("live")).toHaveTextContent("live night");
  });
});

describe("the painted themes", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
    localStorage.clear();
    getSky.mockReset();
    getSky.mockReturnValue(new Promise(() => {}));
    auth.user = { username: "ada", city: "Lyon" };
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const page = () => [
    html.getAttribute("data-sky-phase"), html.getAttribute("data-sky-weather"), html.classList.contains("dark"),
  ];
  const show = (theme, time, props = {}) => {
    if (theme) localStorage.setItem("theme", theme);
    if (time !== undefined) localStorage.setItem("scene-time", time);
    return render(<SkyProvider {...props}><Probe /></SkyProvider>);
  };
  const press = (name) => act(() => screen.getByText(name).click());

  // Sun times of 07:00 and 19:00: dawn, morning, day and evening are the day picture.
  it.each(SCENES)("%s follows the clock, with no weather in it", (id) => {
    for (const [hour, minute, live] of [[7, 5, "dawn"], [9, 0, "morning"], [13, 0, "day"], [19, 5, "evening"], [23, 0, "night"], [3, 0, "night"]]) {
      localStorage.clear();
      vi.setSystemTime(local(hour, minute));
      const { unmount } = show(id);
      const time = live === "night" ? "night" : "day";
      expect(page(), live).toEqual([`${id}-${time}`, "clear", time === "night"]);
      expect(screen.getByTestId("state")).toHaveTextContent(`${id}-${time} clear ${time === "night"} ${id}`);
      expect(screen.getByTestId("live")).toHaveTextContent(`live ${live}`);
      expect(screen.getByTestId("time")).toHaveTextContent("auto");
      unmount();
    }
  });

  it("follows the learner's own sunset, not the 19:00 of everyone", () => {
    vi.setSystemTime(local(13));
    cacheToday(); // the sun set at 12:00
    show("mountains");
    expect(page()).toEqual(["mountains-night", "clear", true]);
  });

  it("turns to night by itself when the sun sets with the app open", () => {
    vi.setSystemTime(local(19, 5));
    show("mountains");
    expect(page()).toEqual(["mountains-day", "clear", false]);
    act(() => vi.advanceTimersByTime(20 * 60 * 1000));
    expect(page()).toEqual(["mountains-night", "clear", true]);
    expect(screen.getByTestId("live")).toHaveTextContent("live night");
  });

  it.each([["day", 23, "night"], ["night", 13, "day"]])("always %s holds at any hour; the greeting keeps the real one", (time, hour, live) => {
    vi.setSystemTime(local(hour));
    show("mountains", time);
    expect(page()).toEqual([`mountains-${time}`, "clear", time === "night"]);
    expect(screen.getByTestId("live")).toHaveTextContent(`live ${live}`);
    act(() => vi.advanceTimersByTime(12 * 60 * 60 * 1000));
    expect(page()).toEqual([`mountains-${time}`, "clear", time === "night"]);
  });

  it("a choice applies at once and stays on the device, over a change of theme too; an unknown one is refused", () => {
    vi.setSystemTime(local(13));
    const { unmount } = show("mountains");
    press("picture night");
    expect(page()).toEqual(["mountains-night", "clear", true]);
    expect(localStorage.getItem("scene-time")).toBe("night");
    press("picture noon");
    expect(localStorage.getItem("scene-time")).toBe("night");
    press("garden");
    expect(page()).toEqual(["garden", "clear", false]);
    press("mountains");
    expect(page()).toEqual(["mountains-night", "clear", true]);
    unmount();
    show();
    expect(page()).toEqual(["mountains-night", "clear", true]);
    press("picture auto");
    expect(page()).toEqual(["mountains-day", "clear", false]);
    expect(localStorage.getItem("scene-time")).toBe("auto");
  });

  it.each(["noon", "", "toString", "__proto__", "Day"])("an unknown stored time (%s) follows the clock", (stored) => {
    vi.setSystemTime(local(13));
    show("mountains", stored);
    expect(screen.getByTestId("time")).toHaveTextContent("auto");
    expect(page()).toEqual(["mountains-day", "clear", false]);
  });

  it("the time of the picture changes nothing on the other themes", () => {
    vi.setSystemTime(local(13));
    show("sky", "night");
    expect(page()).toEqual(["day", "clear", false]);
    press("garden");
    expect(page()).toEqual(["garden", "clear", false]);
  });

  it("blocked storage: a usable page, and a choice lasts for the visit", () => {
    vi.setSystemTime(local(13));
    for (const method of ["getItem", "setItem"]) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error("blocked");
      });
    }
    show();
    expect(page()).toEqual(["day", "clear", false]);
    press("mountains");
    press("picture night");
    expect(page()).toEqual(["mountains-night", "clear", true]);
  });

  it("the kit picks the picture with its time of day, and stores nothing", () => {
    localStorage.setItem("scene-time", "day");
    const { rerender } = render(<SkyProvider override={{ phase: "night", weather: "snow", theme: "mountains" }}><Probe /></SkyProvider>);
    expect(page()).toEqual(["mountains-night", "clear", true]);
    rerender(<SkyProvider override={{ phase: "evening", weather: "snow", theme: "mountains" }}><Probe /></SkyProvider>);
    expect(page()).toEqual(["mountains-day", "clear", false]);
    press("picture night");
    expect(page()).toEqual(["mountains-day", "clear", false]);
    expect(localStorage.getItem("scene-time")).toBe("day");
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

  const runCached = (iso, data, { token = true, key } = {}) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(iso));
    localStorage.clear();
    if (token) localStorage.setItem("access_token", "t");
    const d = new Date(iso);
    const k = key ?? `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}|Lyon`;
    localStorage.setItem("sky-body", JSON.stringify({ key: k, data }));
    html.classList.remove("dark");
    html.removeAttribute("data-sky-phase");
    html.removeAttribute("data-sky-weather");
    new Function(src)();
    const out = {
      phase: html.getAttribute("data-sky-phase"),
      weather: html.getAttribute("data-sky-weather"),
      dark: html.classList.contains("dark"),
    };
    vi.useRealTimers();
    return out;
  };

  it("reads today's cached body: the same sky as lib/sky.js at any time", () => {
    const bodies = [
      earlyDark(),
      earlyDark(95),
      { ...earlyDark(45), hourly: [null, { at: local(0).toISOString(), code: 45 }, { at: local(14).toISOString(), code: 61 }] },
      { available: true, sunrise: null, sunset: null, polar: "night", hourly: [] },
      { available: true, sunrise: null, sunset: null, polar: "day", hourly: [{ at: local(1).toISOString(), code: 2 }] },
      { available: false },
    ];
    for (const data of bodies) {
      for (const [h, m] of [[3, 30], [3, 50], [4, 10], [6, 0], [9, 0], [11, 50], [12, 10], [13, 0], [15, 0], [23, 0]]) {
        const when = local(h, m);
        expect(runCached(when.toISOString(), data), `${JSON.stringify(data)} ${h}:${m}`).toEqual(
          skyFor({ nowMs: when.getTime(), sky: data }),
        );
      }
    }
  });

  it("ignores the cached body without a signed-in token; of another day it takes the sun alone", () => {
    const iso = local(13).toISOString();
    expect(runCached(iso, earlyDark(), { token: false })).toEqual({ phase: "day", weather: "clear", dark: false });
    expect(runCached(iso, older(1).data, { key: older(1).key })).toEqual({ phase: "night", weather: "clear", dark: true });
    expect(runCached(iso, earlyDark())).toEqual({ phase: "night", weather: "snow", dark: true });
  });

  it("an older body gives the same sky in the script and in the provider, for every theme that follows the clock", () => {
    const bodies = [
      older(1), older(3), older(14), older(15), older(180),
      older(2, { available: true, sunrise: null, sunset: null, polar: "night", hourly: [] }),
      older(2, { available: true, sunrise: null, sunset: null, polar: "day", hourly: [] }),
      { ...older(1), data: { available: false } },
      { ...older(1), data: { available: true, sunrise: "soon", sunset: "late", polar: null, hourly: [] } },
      { ...older(1), key: "yesterday|Lyon" }, { ...older(1), key: "|Lyon" }, { ...older(1), data: null },
    ];
    const page = () => ({ phase: html.getAttribute("data-sky-phase"), weather: html.getAttribute("data-sky-weather"), dark: html.classList.contains("dark") });
    vi.useFakeTimers({ toFake: ["Date"] });
    for (const [i, entry] of bodies.entries()) {
      for (const theme of ["sky", "mountains"]) {
        for (const [h, m] of [[3, 30], [4, 10], [6, 0], [9, 0], [11, 50], [12, 30], [18, 0], [19, 5], [23, 0]]) {
          vi.setSystemTime(local(h, m));
          localStorage.clear();
          localStorage.setItem("access_token", "t");
          localStorage.setItem("theme", theme);
          localStorage.setItem("sky-body", JSON.stringify(entry));
          html.className = "";
          html.setAttribute("data-sky-phase", "none");
          new Function(src)();
          const script = page();
          html.setAttribute("data-sky-phase", "none");
          applyInitialSky();
          expect(script, `${i} ${theme} ${h}:${m}`).toEqual(page());
          expect(script.weather).toBe("clear");
          // At 18:00, long after its sunset, up to two weeks later. Then 07:00 and 19:00 again.
          const phase = i < 3 ? "night" : "day";
          if (i < 5 && h === 18) expect(script.phase, `${i}`).toBe(theme === "sky" ? phase : `mountains-${phase}`);
        }
      }
    }
    vi.useRealTimers();
  });

  it("a pinned theme still wins over the cached body, the weather stays", () => {
    localStorage.setItem("theme", "day");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(local(13));
    localStorage.setItem("access_token", "t");
    cacheToday();
    new Function(src)();
    vi.useRealTimers();
    expect(html.getAttribute("data-sky-phase")).toBe("day");
    expect(html.getAttribute("data-sky-weather")).toBe("snow");
    expect(html.classList.contains("dark")).toBe(false);
  });

  // The script has its own copy of the list of themes: every one of them, and
  // values that are none, paint what the provider's first frame paints; a painted
  // one with each time of its picture, and with values that are none.
  it("paints each theme as the provider does, over a cached body too", () => {
    const page = () => ({
      phase: html.getAttribute("data-sky-phase"),
      weather: html.getAttribute("data-sky-weather"),
      dark: html.classList.contains("dark"),
    });
    const stored = [...THEMES.map((t) => t.id), "dark", "light", "purple", "toString", "constructor", "__proto__", "", "mountains-day"];
    const times = [null, "auto", "day", "night", "noon", "toString", ""];
    vi.useFakeTimers({ toFake: ["Date"] });
    for (const [theme, hour, time] of stored.flatMap((id) => [9, 13, 23].flatMap((h) => times.map((x) => [id, h, x])))) {
      vi.setSystemTime(local(hour));
      localStorage.clear();
      localStorage.setItem("access_token", "t");
      localStorage.setItem("theme", theme);
      if (time !== null) localStorage.setItem("scene-time", time);
      cacheToday();
      html.className = "dark";
      html.setAttribute("data-sky-phase", "none");
      new Function(src)();
      const script = page();
      html.className = "";
      html.setAttribute("data-sky-phase", "none");
      applyInitialSky();
      expect(script, `${theme} ${hour} ${time}`).toEqual(page());
      const known = FIXED.find((t) => t.id === theme);
      if (known) expect(script).toEqual({ phase: theme, weather: "clear", dark: known.mode === "dark" });
      if (SCENES.includes(theme)) {
        // The cached sun set at 12:00.
        const picture = ["day", "night"].includes(time) ? time : hour === 9 ? "day" : "night";
        expect(script).toEqual({ phase: `${theme}-${picture}`, weather: "clear", dark: picture === "night" });
      }
    }
    vi.useRealTimers();
  });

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
