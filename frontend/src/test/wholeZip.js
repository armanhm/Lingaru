/** The bytes of the smallest whole ZIP with one empty file, as the export sends them. */
export function zipBlob(cutOff = 0) {
  const name = [...new TextEncoder().encode("a")];
  const file = [0x50, 0x4b, 3, 4, ...new Array(22).fill(0), 1, 0, 0, 0, ...name];
  const list = [0x50, 0x4b, 1, 2, ...new Array(24).fill(0), 1, 0, ...new Array(16).fill(0), ...name];
  const end = [0x50, 0x4b, 5, 6, 0, 0, 0, 0, 1, 0, 1, 0, list.length, 0, 0, 0, file.length, 0, 0, 0, 0, 0];
  const all = [...file, ...list, ...end];
  return new Blob([new Uint8Array(all.slice(0, all.length - cutOff))], { type: "application/zip" });
}
