// Checks the painted pictures from the committed files alone, without a
// browser: a picture that was changed but not measured again fails here.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import {
  DATA_FILE, FORMATS, MAX_PICTURE_BYTES, PICTURES, SPOT_NAMES, TIMES,
  cellsOf, judge, pictureName, problemsOf, webpSize,
} from './paint.mjs';
import { luminance } from '../tokens/contrast.mjs';

const data = JSON.parse(readFileSync(DATA_FILE, 'utf8'));
const read = (file) => readFileSync(join(PICTURES, file));
const files = readdirSync(PICTURES);
const copy = () => structuredClone(data);
const scenes = Object.keys(data);

test('the committed pictures are the measured ones, within every limit', () => {
  assert.deepEqual(problemsOf(data, read, { files }), []);
});

test('every scene has a picture by day and by night, wide and tall, and there is no other file', () => {
  assert.ok(scenes.length > 0);
  const expected = scenes.flatMap((id) => TIMES.flatMap((time) =>
    Object.keys(FORMATS).map((format) => pictureName(id, time, format))));
  assert.deepEqual([...files].sort(), expected.sort());
  assert.match(problemsOf(data, read, { files: [...files, 'moon-day-wide.webp'] }).join('\n'), /moon-day-wide\.webp.*no data/);
});

test('only the scenes that are asked for are checked, by their whole id', () => {
  const broken = copy();
  delete broken['japanese-garden'].day;
  assert.deepEqual(problemsOf(broken, read, { ids: ['mountains'] }), []);
  assert.equal(problemsOf(broken, read, { ids: ['japanese-garden'] }).length, 1);
});

test('a changed picture that was not measured again is refused', () => {
  const changed = (file) => {
    const bytes = Buffer.from(read(file));
    if (file === 'mountains-day-wide.webp') bytes[bytes.length - 10] ^= 1;
    return bytes;
  };
  const problems = problemsOf(data, changed);
  assert.equal(problems.length, 1);
  assert.match(problems[0], /mountains-day-wide\.webp.*npm run scenes/);
});

test('a missing picture, time, format, scene or soft version is refused', () => {
  const missingFile = (file) => {
    if (file === 'mountains-day-tall.webp') throw new Error('ENOENT');
    return read(file);
  };
  assert.match(problemsOf(data, missingFile).join('\n'), /mountains-day-tall\.webp/);
  for (const [remove, expected] of [
    [(d) => delete d['japanese-garden'], /japanese-garden/],
    [(d) => delete d.mountains.night, /mountains night/],
    [(d) => delete d.mountains.day.tall, /mountains day tall/],
    [(d) => delete d.mountains.day.soft, /mountains day.*soft/],
  ]) {
    const broken = copy();
    remove(broken);
    assert.match(problemsOf(broken, read).join('\n'), expected);
  }
});

test('a picture or a soft version that is too heavy is refused', () => {
  const heavy = Buffer.concat([read('mountains-day-wide.webp'), Buffer.alloc(MAX_PICTURE_BYTES)]);
  const problems = problemsOf(data, (file) => (file === 'mountains-day-wide.webp' ? heavy : read(file)));
  assert.match(problems.join('\n'), /more than 350 KB/);

  const broken = copy();
  broken.mountains.day.soft += 'A'.repeat(2560);
  assert.match(problemsOf(broken, read).join('\n'), /soft.*2\.5 KB/);
});

test('a soft version that was changed or not measured, or that is out of the range, is refused', () => {
  const changed = copy();
  changed.mountains.day.soft = changed.mountains.night.soft;
  assert.match(problemsOf(changed, read).join('\n'), /mountains day.*soft.*npm run scenes/);

  const unmeasured = copy();
  delete unmeasured.mountains.day.softSpots;
  assert.match(problemsOf(unmeasured, read).join('\n'), /mountains day soft.*spots/);

  const dark = copy();
  dark.mountains.day.softSpots[0].hex = '#7a7a7a';
  assert.match(problemsOf(dark, read).join('\n'), /mountains day soft.*darkest.*0\.235/);
});

test('a spot out of the range, or a missing one, is refused', () => {
  const dark = copy();
  dark.mountains.day.wide.spots[0].hex = '#7a7a7a';
  assert.match(problemsOf(dark, read).join('\n'), /mountains day wide.*darkest.*0\.235/);

  const bright = copy();
  bright.mountains.night.tall.spots[1].hex = '#7a7a7a';
  assert.match(problemsOf(bright, read).join('\n'), /mountains night tall.*lightest.*0\.13/);

  const fewer = copy();
  fewer.mountains.day.wide.spots.pop();
  assert.match(problemsOf(fewer, read).join('\n'), /mountains day wide.*spots/);
});

test('the measurement names the five spots and says where a cell leaves the range', () => {
  const cells = [
    { x: 0, y: 0, hex: '#ffffff' }, { x: 8, y: 0, hex: '#ff8080' }, { x: 16, y: 0, hex: '#80ff80' },
    { x: 0, y: 8, hex: '#8080ff' }, { x: 8, y: 8, hex: '#202020' }, { x: 16, y: 8, hex: '#c0c0c0' },
  ];
  const { spots, outside } = judge(cells, 'day');
  assert.deepEqual(spots.map((spot) => spot.name), SPOT_NAMES);
  assert.deepEqual(spots.map((spot) => spot.hex), ['#202020', '#ffffff', '#ff8080', '#80ff80', '#8080ff']);
  assert.deepEqual(outside.map(({ x, y }) => [x, y]), [[8, 8]]);
  assert.deepEqual(judge(cells, 'night').outside.length, 5);
});

test('a cell is the mean of its light, not of its bytes', () => {
  // The left half of the cell is black, the right half white.
  const pixels = new Uint8Array(8 * 8 * 4).map((_, i) => (i % 4 === 3 || Math.floor(i / 4) % 8 >= 4 ? 255 : 0));
  const cells = cellsOf(pixels, { width: 8, height: 8 }, 8);
  assert.equal(cells.length, 1);
  assert.ok(Math.abs(luminance(cells[0].hex) - 0.5) < 0.005, `${cells[0].hex} is ${luminance(cells[0].hex)}`);
});

test('an even colour keeps its hex, and the last cells reach the edge', () => {
  const pixels = new Uint8Array(12 * 10 * 4).map((_, i) => [18, 52, 86, 255][i % 4]);
  const cells = cellsOf(pixels, { width: 12, height: 10 }, 8);
  assert.deepEqual(cells.map(({ x, y }) => [x, y]), [[0, 0], [4, 0], [0, 2], [4, 2]]);
  assert.ok(cells.every(({ hex }) => hex === '#123456'));
});

test('the size of a picture is read from the file itself', () => {
  assert.deepEqual(webpSize(read('mountains-day-wide.webp')), { width: 2400, height: 1500 });
  assert.deepEqual(webpSize(read('mountains-day-tall.webp')), { width: 1200, height: 2400 });
  assert.throws(() => webpSize(Buffer.from('not a picture at all, only words')), /WebP/);
});
