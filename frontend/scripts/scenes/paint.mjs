// Paints the background pictures of the two painted themes and measures them.
//
//   npm run scenes                  paint every scene
//   npm run scenes -- mountains     paint one scene
//
// paint.html does the painting, in a headless Chrome. This file saves each
// picture as WebP in src/assets/scenes, reads the saved picture back, and
// measures it as a screen shows it, in cells of 8 by 8 pixels. Words stand
// straight on the pictures, so every cell must stay within RANGE. The results
// go to src/design/scenes.data.json, which the contrast tests and the app use.
// When something is out of its limit, nothing is written.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { luminance } from '../tokens/contrast.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const PICTURES = join(here, '../../src/assets/scenes');
export const DATA_FILE = join(here, '../../src/design/scenes.data.json');

export const SCENES = ['mountains', 'japanese-garden'];
export const TIMES = ['day', 'night'];
// `seen` is the size at which a picture covers the screen it is measured for:
// 1440x900 for the wide one, 390x844 for the tall one (a little wider, so the
// strips that this phone cuts off are measured too).
export const FORMATS = {
  wide: { width: 2400, height: 1500, seen: { width: 1440, height: 900 } },
  tall: { width: 1200, height: 2400, seen: { width: 422, height: 844 } },
};
// The luminance (WCAG) that every cell of a picture must keep.
export const RANGE = { day: { least: 0.235 }, night: { most: 0.13 } };
export const SPOT_NAMES = ['darkest', 'lightest', 'reddest', 'greenest', 'bluest'];
export const MAX_PICTURE_BYTES = 350 * 1024;
export const SOFT = { width: 64, height: 40, maxLength: 2560 };

export const pictureName = (id, time, format) => `${id}-${time}-${format}.webp`;

const SOFT_START = 'data:image/webp;base64,';
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const inRange = (hex, time) => {
  const { least = 0, most = 1 } = RANGE[time];
  const light = luminance(hex);
  return light >= least && light <= most;
};
const rangeText = (time) => (time === 'day' ? `at least ${RANGE.day.least}` : `at most ${RANGE.night.most}`);
const channels = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

// The value of a byte of a colour in linear light, and back (IEC 61966-2-1).
const LINEAR = Array.from({ length: 256 }, (_, byte) => {
  const v = byte / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});
const byteOf = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));

/**
 * The colours of all cells of `side` by `side` pixels, the last ones flush with
 * the edge so that no pixel is left out. `pixels` are bytes, four to a pixel.
 * A cell is the mean of its light, as an eye sees it from a distance: the
 * mean of the bytes themselves would come out too dark.
 */
export function cellsOf(pixels, { width, height }, side) {
  const starts = (length) => {
    const list = [];
    for (let at = 0; at < length; at += side) list.push(Math.min(at, length - side));
    return list;
  };
  const cells = [];
  for (const y of starts(height)) {
    for (const x of starts(width)) {
      const sum = [0, 0, 0];
      for (let row = y; row < y + side; row++) {
        for (let i = 4 * (row * width + x), end = i + 4 * side; i < end; i += 4) {
          for (let channel = 0; channel < 3; channel++) sum[channel] += LINEAR[pixels[i + channel]];
        }
      }
      const hex = sum.map((v) => byteOf(v / side ** 2).toString(16).padStart(2, '0')).join('');
      cells.push({ x, y, hex: `#${hex}` });
    }
  }
  return cells;
}

/** The five extreme cells of a picture, and every cell out of the range. */
export function judge(cells, time) {
  const most = (value) => cells.reduce((best, cell) => (value(cell.hex) > value(best.hex) ? cell : best));
  // How far one channel stands above the mean of the other two.
  const tint = (channel) => (hex) => {
    const rgb = channels(hex);
    return 1.5 * rgb[channel] - (rgb[0] + rgb[1] + rgb[2]) / 2;
  };
  const measures = [(hex) => -luminance(hex), luminance, tint(0), tint(1), tint(2)];
  return {
    spots: SPOT_NAMES.map((name, i) => ({ name, hex: most(measures[i]).hex })),
    outside: cells.filter((cell) => !inRange(cell.hex, time)),
  };
}

/** Width and height from the header of a WebP file (lossy, lossless or extended). */
export function webpSize(bytes) {
  if (bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WEBP') {
    throw new Error('not a WebP file');
  }
  const kind = bytes.toString('latin1', 12, 16);
  if (kind === 'VP8 ') {
    return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
  }
  if (kind === 'VP8L') {
    const bits = bytes.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (kind === 'VP8X') {
    return { width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
  }
  throw new Error(`a WebP file of an unknown kind: ${kind}`);
}

function spotProblems(where, spots = [], time) {
  const problems = [];
  if (spots.map((spot) => spot.name).join() !== SPOT_NAMES.join()) {
    problems.push(`${where}: the spots must be ${SPOT_NAMES.join(', ')}`);
  }
  for (const { name, hex } of spots) {
    if (!inRange(hex, time)) {
      problems.push(`${where}: the ${name} spot ${hex} has a luminance of ${luminance(hex).toFixed(3)}, not ${rangeText(time)}`);
    }
  }
  return problems;
}

function softProblems(where, { soft, softSha256, softSpots }, time) {
  if (typeof soft !== 'string' || !soft.startsWith(SOFT_START)) return [`${where}: the soft version is missing`];
  const problems = [];
  if (sha256(soft) !== softSha256) problems.push(`${where}: the soft version is not the one that was measured: run npm run scenes`);
  if (soft.length > SOFT.maxLength) problems.push(`${where}: the soft version is larger than 2.5 KB`);
  const { width, height } = webpSize(Buffer.from(soft.slice(SOFT_START.length), 'base64'));
  if (width !== SOFT.width || height !== SOFT.height) {
    problems.push(`${where}: the soft version is ${width}x${height}, not ${SOFT.width}x${SOFT.height}`);
  }
  problems.push(...spotProblems(`${where} soft`, softSpots, time));
  return problems;
}

function pictureProblems(where, id, time, format, entry, read) {
  const file = pictureName(id, time, format);
  if (entry.file !== file) return [`${where}: the file must be ${file}, not ${entry.file}`];
  let bytes;
  try {
    bytes = read(file);
  } catch {
    return [`${where}: ${file} is missing`];
  }
  const problems = [];
  if (bytes.length > MAX_PICTURE_BYTES) problems.push(`${file}: ${bytes.length} bytes, more than 350 KB`);
  if (sha256(bytes) !== entry.sha256 || bytes.length !== entry.bytes) {
    problems.push(`${file} is not the picture that was measured: run npm run scenes`);
  }
  const size = webpSize(bytes);
  const wanted = FORMATS[format];
  for (const side of ['width', 'height']) {
    if (size[side] !== wanted[side] || entry[side] !== wanted[side]) {
      problems.push(`${file}: the ${side} is ${size[side]} (${entry[side]} in the data), not ${wanted[side]}`);
    }
  }
  problems.push(...spotProblems(where, entry.spots, time));
  return problems;
}

/**
 * Everything wrong with the data file and its pictures, one line each. `read`
 * returns the bytes of a picture, `files` are the names in the folder of the
 * pictures, `ids` the scenes to look at.
 */
export function problemsOf(data, read, { files = [], ids = SCENES } = {}) {
  const problems = [];
  for (const id of Object.keys(data)) if (!SCENES.includes(id)) problems.push(`${id}: not a scene`);
  const known = Object.values(data).flatMap((scene) => TIMES.flatMap((time) =>
    Object.keys(FORMATS).map((format) => scene[time]?.[format]?.file)));
  for (const file of files) if (!known.includes(file)) problems.push(`${file}: a picture with no data`);
  for (const id of ids) {
    if (!data[id]) {
      problems.push(`${id}: the scene is missing`);
      continue;
    }
    for (const time of TIMES) {
      const entry = data[id][time];
      if (!entry) {
        problems.push(`${id} ${time}: missing`);
        continue;
      }
      problems.push(...softProblems(`${id} ${time}`, entry, time));
      for (const format of Object.keys(FORMATS)) {
        const where = `${id} ${time} ${format}`;
        if (!entry[format]) problems.push(`${where}: missing`);
        else problems.push(...pictureProblems(where, id, time, format, entry[format], read));
      }
    }
  }
  return problems;
}

function report(where, cells, time) {
  const { spots, outside } = judge(cells, time);
  const light = (name) => luminance(spots.find((spot) => spot.name === name).hex).toFixed(3);
  console.log(`${where}: darkest ${light('darkest')}, lightest ${light('lightest')}`);
  const problems = [];
  if (outside.length > 0) {
    const worst = outside
      .map((cell) => ({ ...cell, light: luminance(cell.hex) }))
      .sort((a, b) => (time === 'day' ? a.light - b.light : b.light - a.light))
      .slice(0, 5)
      .map((cell) => `${cell.hex} (${cell.light.toFixed(3)}) at ${cell.x},${cell.y}`);
    problems.push(`${where}: ${outside.length} cells are not ${rangeText(time)}, the worst: ${worst.join('; ')}`);
  }
  return { spots, problems };
}

async function main(asked) {
  const unknown = asked.filter((id) => !SCENES.includes(id));
  if (unknown.length > 0) throw new Error(`unknown scene ${unknown.join(', ')}; there are ${SCENES.join(', ')}`);
  const { chromium } = await import('@playwright/test');
  const browser = await chromium.launch({ channel: 'chrome' });
  const files = new Map();
  const painted = {};
  const problems = [];
  try {
    const page = await browser.newPage();
    await page.goto(pathToFileURL(join(here, 'paint.html')).href);
    for (const id of asked.length > 0 ? asked : SCENES) {
      painted[id] = {};
      for (const time of TIMES) {
        const entry = (painted[id][time] = {});
        for (const [format, { width, height, seen }] of Object.entries(FORMATS)) {
          const where = `${id} ${time} ${format}`;
          const result = await page.evaluate((order) => window.makePicture(order), {
            scene: id, time, width, height, seen, maxBytes: MAX_PICTURE_BYTES,
            soft: format === 'wide' ? SOFT : null,
          });
          const bytes = Buffer.from(result.picture, 'base64');
          const measured = report(where, cellsOf(Buffer.from(result.pixels, 'base64'), seen, 8), time);
          problems.push(...measured.problems);
          console.log(`${where}: ${(bytes.length / 1024).toFixed(0)} KB at quality ${result.quality}`);
          if (result.soft) {
            entry.soft = SOFT_START + result.soft;
            const soft = report(`${id} ${time} soft`, cellsOf(Buffer.from(result.softPixels, 'base64'), SOFT, 1), time);
            entry.softSha256 = sha256(entry.soft);
            entry.softSpots = soft.spots;
            problems.push(...soft.problems);
          }
          const file = pictureName(id, time, format);
          files.set(file, bytes);
          entry[format] = { file, sha256: sha256(bytes), bytes: bytes.length, width, height, spots: measured.spots };
        }
      }
    }
  } finally {
    await browser.close();
  }

  const before = existsSync(DATA_FILE) ? JSON.parse(readFileSync(DATA_FILE, 'utf8')) : {};
  const data = Object.fromEntries(SCENES.filter((id) => painted[id] ?? before[id]).map((id) => [id, painted[id] ?? before[id]]));
  // Only the scenes painted now: the first run for one scene has no other yet.
  const bytesOf = (file) => files.get(file) ?? readFileSync(join(PICTURES, file));
  problems.push(...problemsOf(data, bytesOf, { ids: Object.keys(painted) }));
  if (problems.length > 0) {
    console.error(`\nNothing was written:\n${[...new Set(problems)].join('\n')}`);
    process.exitCode = 1;
    return;
  }
  mkdirSync(PICTURES, { recursive: true });
  for (const [file, bytes] of files) writeFileSync(join(PICTURES, file), bytes);
  writeFileSync(DATA_FILE, `${JSON.stringify(data, null, 2)}\n`);
  console.log(`\n${files.size} pictures and ${DATA_FILE} are written. Now run npm run tokens.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main(process.argv.slice(2));
