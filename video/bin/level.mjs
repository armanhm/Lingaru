// The level of the sound. Gemini reads one line louder than the next, and all of them
// quieter than the social apps play.
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { decibels, limitPeaks, parseLoudness, ratioOf, readWav, writeWav } from "../src/sound.mjs";
import { root } from "./browser.mjs";

// What YouTube and Instagram play at.
const LOUDNESS = -14;
// The true peak allowed is -1 dB; coding the sound as AAC may add a little.
const CEILING = -1.5;
// The recordings are mono and the video is stereo: the same sound on both sides is this much
// louder than on one.
const BOTH_SIDES = decibels(Math.SQRT2);

// How loud a file is and how high it peaks, with the ffmpeg that comes with Remotion.
// It cannot measure less than 0.4 s: a line that short is `padded` with silence, which is
// left out otherwise because it makes a line seem quieter than it is.
export function measure(file, { padded = false } = {}) {
  const { status, stderr, error } = spawnSync(
    process.execPath,
    [
      join(root, "node_modules/@remotion/cli/remotion-cli.js"),
      ...["ffmpeg", "-hide_banner", "-nostats", "-i", file, "-vn"],
      ...["-af", `${padded ? "apad=pad_dur=0.4," : ""}loudnorm=print_format=json`, "-f", "null", "-"],
    ],
    { cwd: root, encoding: "utf8" },
  );
  if (error) throw error;
  if (status !== 0) throw new Error(`ffmpeg could not read ${file}:\n${stderr.trim()}`);
  return parseLoudness(stderr);
}

// Writes every recording of `from` into `to`, each with one gain from start to end, so that
// the voice cannot pump. Only the peaks that would then be too high are lowered.
export function levelVoice(voice, from, to) {
  const gains = [];
  let lowered = 0;
  // The same words said twice share a file.
  const files = new Map(voice.lines.map(({ file, seconds }) => [file, seconds]));
  for (const [file, seconds] of files) {
    const { loudness, peak } = measure(join(from, file), { padded: seconds < 0.5 });
    const gain = LOUDNESS - loudness - BOTH_SIDES;
    const { samples, rate } = readWav(readFileSync(join(from, file)));
    const louder = samples.map((x) => x * ratioOf(gain));
    writeFileSync(join(to, file), writeWav({ samples: limitPeaks(louder, rate, ratioOf(CEILING)), rate, channels: 2 }));
    gains.push(gain);
    lowered = Math.max(lowered, peak + gain - CEILING);
  }
  return { least: Math.min(...gains), most: Math.max(...gains), lowered };
}
