import test from "node:test";
import assert from "node:assert/strict";
import { isWholeZip } from "./wholeZip.js";

const bytes = (size, fill) => {
  const view = new DataView(new ArrayBuffer(size));
  fill(view);
  return new Uint8Array(view.buffer);
};
const text = (words) => new TextEncoder().encode(words);
const join = (...parts) => new Uint8Array(parts.flatMap((part) => [...part]));

const END = 0x06054b50;
const end = ({ count = 1, size, offset, comment = "" }) =>
  join(
    bytes(22, (v) => {
      v.setUint32(0, END, true);
      v.setUint16(8, count, true);
      v.setUint16(10, count, true);
      v.setUint32(12, size, true);
      v.setUint32(16, offset, true);
      v.setUint16(20, text(comment).length, true);
    }),
    text(comment),
  );
const end64 = ({ size, offset }) =>
  join(
    bytes(56, (v) => {
      v.setUint32(0, 0x06064b50, true);
      v.setBigUint64(4, 44n, true);
      v.setBigUint64(24, 1n, true);
      v.setBigUint64(32, 1n, true);
      v.setBigUint64(40, BigInt(size), true);
      v.setBigUint64(48, BigInt(offset), true);
    }),
    bytes(20, (v) => {
      v.setUint32(0, 0x07064b50, true);
      v.setBigUint64(8, BigInt(offset + size), true);
      v.setUint32(16, 1, true);
    }),
  );

const FILES = join(text("PK\x03\x04"), new Uint8Array(3000).fill(7));
const LIST = join(text("PK\x01\x02"), new Uint8Array(60));
const place = { size: LIST.length, offset: FILES.length };
const zip = (options) => join(FILES, LIST, end({ ...place, ...options }));
const zip64 = (options) => join(FILES, LIST, end64(place), end({ ...place, ...options }));
const FULL = 0xffffffff;

const whole = (data) => isWholeZip(new Blob([data]));

test("a whole ZIP is whole, with a comment and as ZIP64 too", async () => {
  assert.equal(await whole(zip()), true);
  assert.equal(await whole(zip({ comment: "made by Lingaru" })), true);
  assert.equal(await whole(zip({ comment: "x".repeat(65535) })), true);
  assert.equal(await whole(zip64({ size: FULL, offset: FULL, count: 0xffff })), true);
  // Python writes the ZIP64 end from 2 GB on, beside numbers that still fit the old one.
  assert.equal(await whole(zip64()), true);
  assert.equal(await whole(zip64({ size: FULL, offset: FULL, comment: "bye" })), true);
});

test("a ZIP cut off anywhere is not", async () => {
  for (const data of [zip(), zip({ comment: "made by Lingaru" }), zip64({ size: FULL, offset: FULL })]) {
    for (const length of [0, 1, 21, 100, FILES.length, FILES.length + 20, data.length - 23, data.length - 22, data.length - 1]) {
      assert.equal(await whole(data.slice(0, length)), false, `${length} of ${data.length}`);
    }
  }
});

test("the end of a ZIP inside the ZIP is not its end", async () => {
  // A learner's own ZIP is stored as it is, and the download stopped right after it.
  assert.equal(await whole(join(FILES, zip())), false);
  assert.equal(await whole(join(FILES, zip64({ size: FULL, offset: FULL }))), false);
});

test("a comment that holds the mark of an end does not hide the real one", async () => {
  assert.equal(await whole(zip({ comment: "PK\x05\x06 and more words, long enough for one" })), true);
});

test("anything else is not a ZIP", async () => {
  assert.equal(await whole(text("<html>502 Bad Gateway</html>")), false);
  assert.equal(await isWholeZip("zip"), false);
  assert.equal(await isWholeZip(undefined), false);
});
