import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { weatherGroup, phaseAt, skyFor, greetingKey } from "./sky.js";

const MIN = 60 * 1000;
const z = (iso) => Date.parse(iso);
const body = (extra) => ({
  available: true,
  sunrise: null,
  sunset: null,
  polar: null,
  hourly: [],
  ...extra,
});

test("Toronto in December: night at 17:30 local", () => {
  const sky = body({
    sunrise: "2026-12-13T12:42:00Z",
    sunset: "2026-12-13T21:44:00Z",
  });
  const out = skyFor({ nowMs: z("2026-12-13T22:30:00Z"), sky });
  assert.equal(out.phase, "night");
  assert.equal(out.dark, true);
});

test("Paris in June: day at 21:00 local", () => {
  const sky = body({
    sunrise: "2026-06-21T03:47:00Z",
    sunset: "2026-06-21T19:58:00Z",
  });
  const out = skyFor({ nowMs: z("2026-06-21T19:00:00Z"), sky });
  assert.equal(out.phase, "day");
  assert.equal(out.dark, false);
});

test("dawn and evening are 20 minutes around the sun", () => {
  const rise = z("2026-03-20T06:00:00Z");
  const set = z("2026-03-20T18:00:00Z");
  assert.equal(phaseAt(rise - 19 * MIN, rise, set), "dawn");
  assert.equal(phaseAt(rise - 21 * MIN, rise, set), "night");
  assert.equal(phaseAt(rise - 20 * MIN, rise, set), "dawn");
  assert.equal(phaseAt(rise + 19 * MIN, rise, set), "dawn");
  assert.equal(phaseAt(rise + 20 * MIN, rise, set), "morning");
  assert.equal(phaseAt(set - 21 * MIN, rise, set), "day");
  assert.equal(phaseAt(set - 20 * MIN, rise, set), "evening");
  assert.equal(phaseAt(set + 19 * MIN, rise, set), "evening");
  assert.equal(phaseAt(set + 20 * MIN, rise, set), "night");
});

test("morning ends a third into daylight", () => {
  const rise = z("2026-03-20T06:00:00Z");
  const set = z("2026-03-20T18:00:00Z");
  const third = rise + (set - rise) / 3;
  assert.equal(phaseAt(third - 1, rise, set), "morning");
  assert.equal(phaseAt(third, rise, set), "day");
});

test("polar day and polar night", () => {
  const now = z("2026-06-21T02:00:00Z");
  assert.equal(skyFor({ nowMs: now, sky: body({ polar: "day" }) }).phase, "day");
  assert.equal(skyFor({ nowMs: now, sky: body({ polar: "night" }) }).phase, "night");
  assert.equal(
    skyFor({ nowMs: now + 12 * 60 * MIN, sky: body({ polar: "night" }) }).dark,
    true,
  );
});

test("no city falls back to 07:00 and 19:00 local, clear", () => {
  const at = (h, m = 0) => new Date(2026, 5, 10, h, m).getTime();
  for (const sky of [null, { available: false }, body()]) {
    assert.equal(skyFor({ nowMs: at(3), sky }).phase, "night");
    assert.equal(skyFor({ nowMs: at(7, 10), sky }).phase, "dawn");
    assert.equal(skyFor({ nowMs: at(12), sky }).phase, "day");
    assert.equal(skyFor({ nowMs: at(19, 5), sky }).phase, "evening");
    assert.equal(skyFor({ nowMs: at(23), sky }).phase, "night");
    assert.equal(skyFor({ nowMs: at(12), sky }).weather, "clear");
  }
});

test("a sunset not after the sunrise without a polar flag falls back", () => {
  const sky = body({
    sunrise: "2026-12-13T12:00:00Z",
    sunset: "2026-12-13T12:00:00Z",
  });
  const now = new Date(2026, 11, 13, 12, 0).getTime();
  assert.equal(skyFor({ nowMs: now, sky }).phase, "day");
});

test("weather follows the current hour", () => {
  const sky = body({
    sunrise: "2026-12-13T12:42:00Z",
    sunset: "2026-12-13T21:44:00Z",
    hourly: [
      { at: "2026-12-13T13:00:00Z", code: 0 },
      { at: "2026-12-13T14:00:00Z", code: 61 },
      { at: "2026-12-13T15:00:00Z", code: 73 },
    ],
  });
  assert.equal(skyFor({ nowMs: z("2026-12-13T14:30:00Z"), sky }).weather, "rain");
  assert.equal(skyFor({ nowMs: z("2026-12-13T13:10:00Z"), sky }).weather, "clear");
  // before the first entry: the first one
  assert.equal(skyFor({ nowMs: z("2026-12-13T12:00:00Z"), sky }).weather, "clear");
  assert.equal(skyFor({ nowMs: z("2026-12-13T20:00:00Z"), sky }).weather, "snow");
});

test("weather groups", () => {
  const cases = [
    [0, "clear"],
    [1, "clear"],
    [2, "cloudy"],
    [3, "cloudy"],
    [45, "fog"],
    [48, "fog"],
    [51, "rain"],
    [65, "rain"],
    [67, "rain"],
    [81, "rain"],
    [73, "snow"],
    [77, "snow"],
    [85, "snow"],
    [86, "snow"],
    [95, "storm"],
    [96, "storm"],
    [99, "storm"],
    [999, "clear"],
    [null, "clear"],
  ];
  for (const [code, group] of cases) assert.equal(weatherGroup(code), group, String(code));
});

test("test_travel_uses_instants: the phase does not depend on the process time zone", () => {
  const script = `
    import { skyFor } from ${JSON.stringify(new URL("./sky.js", import.meta.url).href)};
    const sky = {
      available: true,
      sunrise: "2026-12-13T12:42:00Z",
      sunset: "2026-12-13T21:44:00Z",
      polar: null,
      hourly: [{ at: "2026-12-13T14:00:00Z", code: 61 }],
    };
    const times = ["2026-12-13T05:00:00Z", "2026-12-13T12:50:00Z", "2026-12-13T16:30:00Z",
      "2026-12-13T21:50:00Z", "2026-12-13T23:30:00Z"];
    console.log(JSON.stringify(times.map((t) => skyFor({ nowMs: Date.parse(t), sky }))));
  `;
  const run = (tz) =>
    execFileSync(process.execPath, ["--input-type=module", "-e", script], {
      env: { ...process.env, TZ: tz },
      encoding: "utf8",
    });
  const tokyo = run("Asia/Tokyo");
  assert.equal(tokyo, run("America/Toronto"));
  assert.equal(tokyo, run("Europe/Paris"));
  const phases = JSON.parse(tokyo).map((r) => r.phase);
  assert.deepEqual(phases, ["night", "dawn", "day", "evening", "night"]);
});

test("greetings", () => {
  const at = (h) => new Date(2026, 5, 10, h, 0).getTime();
  assert.equal(greetingKey(at(9), "morning", false), "today.greeting.morning");
  assert.equal(greetingKey(at(9), "morning", true), "today.greeting.back");
  assert.equal(greetingKey(at(15), "day", false), "today.greeting.afternoon");
  assert.equal(greetingKey(at(15), "evening", false), "today.greeting.evening");
  assert.equal(greetingKey(at(22), "night", false), "today.greeting.evening");
  assert.equal(greetingKey(at(3), "night", true), "today.greeting.back");
});


test("a null or broken hourly entry is skipped, not a crash", () => {
  const sky = body({
    sunrise: "2026-06-15T04:00:00Z",
    sunset: "2026-06-15T20:00:00Z",
    hourly: [null, { at: "2026-06-15T00:00:00Z", code: 61 }, undefined, 7],
  });
  const out = skyFor({ nowMs: z("2026-06-15T12:00:00Z"), sky });
  assert.equal(out.weather, "rain");
});
