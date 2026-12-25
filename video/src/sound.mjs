// The sound of a finished video: every line equally loud, at the level the social apps
// play. Pure functions; ffmpeg does the measuring in bin/level.mjs.
const NOT_READ = "the recording is not a 16-bit mono WAV file";

export const decibels = (ratio) => 20 * Math.log10(ratio);
export const ratioOf = (dB) => 10 ** (dB / 20);

export function readWav(file) {
  if (file.toString("latin1", 0, 4) !== "RIFF" || file.toString("latin1", 8, 12) !== "WAVE") throw new Error(NOT_READ);
  let rate = null;
  for (let at = 12; at + 8 <= file.length; ) {
    const name = file.toString("latin1", at, at + 4);
    const size = file.readUInt32LE(at + 4);
    const start = at + 8;
    if (name === "fmt ") {
      const [format, channels, bits] = [0, 2, 14].map((offset) => file.readUInt16LE(start + offset));
      if (format !== 1 || channels !== 1 || bits !== 16) throw new Error(NOT_READ);
      rate = file.readUInt32LE(start + 4);
    }
    if (name === "data" && rate) {
      const count = Math.floor(Math.min(size, file.length - start) / 2);
      const samples = Float64Array.from({ length: count }, (_, i) => file.readInt16LE(start + 2 * i) / 32768);
      return { samples, rate };
    }
    at = start + size + (size % 2);
  }
  throw new Error(NOT_READ);
}

// The same samples on every channel.
export function writeWav({ samples, rate, channels = 1 }) {
  const frame = 2 * channels;
  const file = Buffer.alloc(44 + frame * samples.length);
  file.write("RIFF", 0, "latin1");
  file.writeUInt32LE(file.length - 8, 4);
  file.write("WAVEfmt ", 8, "latin1");
  file.writeUInt32LE(16, 16);
  file.writeUInt16LE(1, 20);
  file.writeUInt16LE(channels, 22);
  file.writeUInt32LE(rate, 24);
  file.writeUInt32LE(frame * rate, 28);
  file.writeUInt16LE(frame, 32);
  file.writeUInt16LE(16, 34);
  file.write("data", 36, "latin1");
  file.writeUInt32LE(frame * samples.length, 40);
  samples.forEach((x, i) => {
    const value = Math.max(-32768, Math.min(32767, Math.round(x * 32768)));
    for (let channel = 0; channel < channels; channel += 1) file.writeInt16LE(value, 44 + frame * i + 2 * channel);
  });
  return file;
}

// What YouTube and Instagram play at.
const LOUDNESS = -14;
// The recordings are mono and the video is stereo: the same sound on both sides is this much
// louder than on one.
const BOTH_SIDES = decibels(Math.SQRT2);
// A recording that needs more than this went wrong, and its noise would come up with it.
const MOST_GAIN = 15;

// The gain that brings a recording to the level of the video.
export function gainFor({ loudness }) {
  const gain = LOUDNESS - loudness - BOTH_SIDES;
  if (gain > MOST_GAIN) {
    throw new Error(`the recording is too quiet (${loudness} LUFS, it would need ${gain.toFixed(1)} dB more): make it again`);
  }
  return gain;
}

// Weights that give the value between two samples, at a quarter, a half and three quarters
// of the way: a windowed sinc over this many samples on each side.
const REACH = 12;
const BETWEEN = [0.25, 0.5, 0.75].map((part) =>
  Array.from({ length: 2 * REACH }, (_, i) => {
    const x = i - (REACH - 1) - part;
    return (Math.sin(Math.PI * x) / (Math.PI * x)) * Math.cos((Math.PI * x) / (2 * REACH)) ** 2;
  }),
);

// How high the sound really goes from sample `i` to the next one.
function peakAt(samples, i) {
  let peak = Math.abs(samples[i]);
  for (const weights of BETWEEN) {
    let value = 0;
    for (let k = 0; k < weights.length; k += 1) value += weights[k] * (samples[i + k - REACH + 1] ?? 0);
    peak = Math.max(peak, Math.abs(value));
  }
  return peak;
}

// Seconds the gain takes to go down before a peak, and to come back after it: longer than a
// period of a voice, so words keep their sound; too short to be heard as pumping.
const GLIDE = 0.015;

// The same sound with its peaks at `ceiling` at most. The gain glides down to a peak and
// back up; away from peaks the samples do not change.
export function limitPeaks(samples, rate, ceiling) {
  const reach = Math.round(GLIDE * rate);
  const { length } = samples;
  const needed = new Float64Array(length).fill(1);
  for (let i = 0; i < length; i += 1) {
    const peak = peakAt(samples, i);
    if (peak <= ceiling) continue;
    // Both samples around the peak, and all from which the glide reaches them.
    const end = Math.min(length - 1, i + 1 + reach);
    for (let k = Math.max(0, i - reach); k <= end; k += 1) needed[k] = Math.min(needed[k], ceiling / peak);
  }
  // The mean over the glide. Near a peak every value is at or under what the peak needs, so
  // the mean is too. Past the ends the first and last values go on.
  const lost = new Float64Array(length + 1);
  for (let i = 0; i < length; i += 1) lost[i + 1] = lost[i] + (1 - needed[i]);
  const sum = (i) => {
    if (i < 0) return i * (1 - needed[0]);
    return i > length ? lost[length] + (i - length) * (1 - needed[length - 1]) : lost[i];
  };
  return samples.map((x, i) => x * (1 - (sum(i + reach + 1) - sum(i - reach)) / (2 * reach + 1)));
}

// What ffmpeg's loudnorm filter measured, in LUFS and in dB of true peak.
export function parseLoudness(printed) {
  const value = (name) => printed.match(new RegExp(`"${name}"\\s*:\\s*"([^"]+)"`))?.[1];
  const [loudness, peak] = [value("input_i"), value("input_tp")];
  if (loudness === undefined || peak === undefined) throw new Error(`ffmpeg measured nothing: ${printed.trim()}`);
  if (!Number.isFinite(Number(loudness))) throw new Error("the sound is silent");
  return { loudness: Number(loudness), peak: Number(peak) };
}
