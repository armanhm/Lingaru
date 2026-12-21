// The sky engine: pure functions from (now, the city's sun times, hourly
// weather) to a phase of the day, a weather group and a greeting. Everything
// is compared as UTC instants; the only local-time paths are the no-city
// fallback sun times and the greeting hour.

const MIN = 60 * 1000;
const EDGE = 20 * MIN;

export function weatherGroup(code) {
  if (typeof code !== "number") return "clear";
  if (code === 2 || code === 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 95 && code <= 99) return "storm";
  return "clear";
}

export function phaseAt(nowMs, sunriseMs, sunsetMs) {
  const morningEnd = sunriseMs + (sunsetMs - sunriseMs) / 3;
  if (nowMs >= sunriseMs - EDGE && nowMs < sunriseMs + EDGE) return "dawn";
  if (nowMs >= sunsetMs - EDGE && nowMs < sunsetMs + EDGE) return "evening";
  if (nowMs >= sunriseMs + EDGE && nowMs < morningEnd) return "morning";
  if (nowMs >= morningEnd && nowMs < sunsetMs - EDGE) return "day";
  return "night";
}

function fallbackTimes(nowMs) {
  const d = new Date(nowMs);
  return [
    new Date(d.getFullYear(), d.getMonth(), d.getDate(), 7).getTime(),
    new Date(d.getFullYear(), d.getMonth(), d.getDate(), 19).getTime(),
  ];
}

function phaseFor(nowMs, sky) {
  const available = sky && sky.available;
  if (available) {
    const rise = Date.parse(sky.sunrise);
    const set = Date.parse(sky.sunset);
    if (Number.isFinite(rise) && Number.isFinite(set) && set > rise) {
      return phaseAt(nowMs, rise, set);
    }
    if (sky.polar === "day") return "day";
    if (sky.polar === "night") return "night";
  }
  const [rise, set] = fallbackTimes(nowMs);
  return phaseAt(nowMs, rise, set);
}

function weatherFor(nowMs, sky) {
  const hourly = sky && sky.available && Array.isArray(sky.hourly) ? sky.hourly : [];
  let current = null;
  let first = null;
  for (const entry of hourly) {
    // The body is read back from storage too, so an entry may be anything.
    if (!entry || typeof entry !== "object") continue;
    const at = Date.parse(entry.at);
    if (!Number.isFinite(at)) continue;
    if (!first || at < first.at) first = { at, code: entry.code };
    if (at <= nowMs && (!current || at > current.at)) current = { at, code: entry.code };
  }
  const pick = current || first;
  return weatherGroup(pick ? pick.code : null);
}

export function skyFor({ nowMs, sky }) {
  const phase = phaseFor(nowMs, sky);
  return { phase, weather: weatherFor(nowMs, sky), dark: phase === "night" };
}

export function greetingKey(nowMs, phase, started) {
  if (new Date(nowMs).getHours() < 12) {
    return started ? "today.greeting.back" : "today.greeting.morning";
  }
  return phase === "evening" || phase === "night"
    ? "today.greeting.evening"
    : "today.greeting.afternoon";
}
