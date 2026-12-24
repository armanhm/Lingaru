// The file extension for a recording's MIME type, so an upload is named for
// what it holds. A blob without a known type is taken for webm.
const EXTENSIONS = {
  "audio/mp4": "mp4",
  "audio/aac": "aac",
  "audio/ogg": "ogg",
  "audio/wav": "wav",
  "audio/mpeg": "mp3",
};

export function audioFileName(blob, base) {
  const type = blob.type.split(";")[0].trim().toLowerCase();
  return `${base}.${EXTENSIONS[type] || "webm"}`;
}
