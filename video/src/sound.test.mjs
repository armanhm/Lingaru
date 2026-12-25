import assert from "node:assert/strict";
import { test } from "node:test";
import { decibels, gainFor, limitPeaks, parseLoudness, readWav, writeWav } from "./sound.mjs";

const RATE = 24000;
const tone = (hz, level, seconds = 0.5, phase = 0) =>
  Float64Array.from({ length: RATE * seconds }, (_, i) => level * Math.sin((2 * Math.PI * hz * i) / RATE + phase));
const highest = (samples) => samples.reduce((most, x) => Math.max(most, Math.abs(x)), 0);

test("a WAV file is read and written without a change", () => {
  const samples = Float64Array.from([0, 0.5, -0.5, 32767 / 32768, -1]);
  const wav = readWav(writeWav({ samples, rate: RATE }));
  assert.equal(wav.rate, RATE);
  assert.deepEqual([...wav.samples], [...samples]);
});

test("a WAV with another chunk before its samples is read", () => {
  const wav = writeWav({ samples: Float64Array.from([0.25]), rate: RATE });
  const extra = Buffer.concat([wav.subarray(0, 36), Buffer.from("LIST\x03\x00\x00\x00abc\x00", "latin1"), wav.subarray(36)]);
  assert.deepEqual([...readWav(extra).samples], [0.25]);
});

test("refuses a file that is not 16-bit mono", () => {
  assert.throws(() => readWav(Buffer.from("not a sound")), /16-bit mono WAV/);
  const stereo = writeWav({ samples: tone(300, 0.1), rate: RATE, channels: 2 });
  assert.throws(() => readWav(stereo), /16-bit mono WAV/);
});

test("two channels carry the same sound", () => {
  const file = writeWav({ samples: Float64Array.from([0.5, -0.25]), rate: RATE, channels: 2 });
  assert.equal(file.readUInt16LE(22), 2);
  assert.deepEqual([44, 46, 48, 50].map((at) => file.readInt16LE(at) / 32768), [0.5, 0.5, -0.25, -0.25]);
});

test("sound under the ceiling is not touched", () => {
  const quiet = tone(300, 0.5);
  assert.deepEqual(limitPeaks(quiet, RATE, 0.8), quiet);
});

test("a peak is lowered to the ceiling, and the rest is left alone", () => {
  const speech = tone(200, 0.5, 1);
  for (let i = 12000; i < 12060; i += 1) speech[i] *= 2.4;
  const limited = limitPeaks(speech, RATE, 0.8);
  assert.ok(highest(limited) <= 0.8);
  assert.ok(highest(limited.slice(11900, 12100)) > 0.7);
  assert.deepEqual(limited.slice(0, 11000), speech.slice(0, 11000));
  assert.deepEqual(limited.slice(13200), speech.slice(13200));
});

test("the gain moves smoothly, so a peak makes no click", () => {
  const flat = new Float64Array(4800).fill(0.5);
  flat[2400] = 1;
  const limited = limitPeaks(flat, RATE, 0.7);
  for (let i = 1; i < flat.length; i += 1) {
    if (i === 2400 || i === 2401) continue;
    assert.ok(Math.abs(limited[i] - limited[i - 1]) < 0.002, `at ${i}`);
  }
});

test("a peak between two samples counts", () => {
  // At a quarter of the rate and this phase, every sample is at 0.707 of the real peak.
  const sound = tone(RATE / 4, 1, 0.5, Math.PI / 4);
  assert.ok(highest(sound) < 0.71);
  assert.ok(highest(limitPeaks(sound, RATE, 0.8)) < 0.58);
});

test("the measures of ffmpeg are read from what it prints", () => {
  const printed = '[Parsed_loudnorm_0 @ 0x1]\n{\n\t"input_i" : "-19.13",\n\t"input_tp" : "-4.62",\n\t"input_lra" : "4.40"\n}\n';
  assert.deepEqual(parseLoudness(printed), { loudness: -19.13, peak: -4.62 });
  assert.throws(() => parseLoudness("Invalid data found"), /Invalid data found/);
  assert.throws(() => parseLoudness('{"input_i" : "-inf", "input_tp" : "-inf"}'), /silent/);
});

test("decibels of a ratio", () => {
  assert.equal(decibels(1), 0);
  assert.equal(Math.round(decibels(0.5)), -6);
});

test("the gain that brings a line to the level, unless the recording is too quiet to be right", () => {
  assert.equal(Math.round(gainFor({ loudness: -19 }) * 10) / 10, 2);
  assert.throws(() => gainFor({ loudness: -40 }), /too quiet/);
});
