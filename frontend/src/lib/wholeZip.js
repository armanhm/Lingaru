/*
 * Did a ZIP arrive to its last byte? The export is streamed, so an answer that
 * breaks off midway still looks like a success. A ZIP ends with a record that
 * says where its list of files is: the list must be there, and end where the
 * record begins. (A ZIP inside the ZIP has such a record too, but its place is
 * counted from another start.) Only the end is read, the size does not matter.
 */
const END = 0x06054b50;
const END_SIZE = 22;
const LONGEST_COMMENT = 0xffff;
const LIST = 0x02014b50;
// ZIP64, for a big one: a longer end record, then a pointer to it, then the usual end.
const END_64 = 0x06064b50;
const END_64_SIZE = 56;
const POINTER = 0x07064b50;
const POINTER_SIZE = 20;

const read = async (blob, from, size) => new DataView(await blob.slice(from, from + size).arrayBuffer());

async function listEndsAt(blob, offset, size, at) {
  if (size < 4 || offset + size !== at) return false;
  return (await read(blob, offset, 4)).getUint32(0, true) === LIST;
}

async function wholeWithEndAt(blob, at, end) {
  if (await listEndsAt(blob, end.getUint32(16, true), end.getUint32(12, true), at)) return true;
  const before = at - POINTER_SIZE - END_64_SIZE;
  if (before < 0) return false;
  const view = await read(blob, before, END_64_SIZE + POINTER_SIZE);
  if (view.getUint32(0, true) !== END_64 || view.getUint32(END_64_SIZE, true) !== POINTER) return false;
  if (Number(view.getBigUint64(END_64_SIZE + 8, true)) !== before) return false;
  return listEndsAt(blob, Number(view.getBigUint64(48, true)), Number(view.getBigUint64(40, true)), before);
}

export async function isWholeZip(blob) {
  if (!(blob instanceof Blob) || blob.size < END_SIZE) return false;
  const start = Math.max(0, blob.size - END_SIZE - LONGEST_COMMENT);
  const tail = await read(blob, start, blob.size - start);
  for (let i = tail.byteLength - END_SIZE; i >= 0; i -= 1) {
    // The comment after the record goes to the last byte.
    const isEnd = tail.getUint32(i, true) === END && i + END_SIZE + tail.getUint16(i + 20, true) === tail.byteLength;
    if (isEnd && (await wholeWithEndAt(blob, start + i, new DataView(tail.buffer, i, END_SIZE)))) return true;
  }
  return false;
}
