// The speech endpoint accepts at most 1000 characters per request
// (backend/apps/media/serializers.py). Longer text is cut at sentence ends.
export const TTS_MAX_CHARS = 1000;

export function splitForTts(text, max = TTS_MAX_CHARS) {
  if (text.length <= max) return [text];
  const chunks = [];
  let current = "";
  const push = (piece) => {
    if (current && current.length + piece.length > max) {
      chunks.push(current.trim());
      current = "";
    }
    current += piece;
  };
  for (const sentence of text.match(/[^.!?…\n]+[.!?…]*\s*|[.!?…]+\s*|\n+/g) || [text]) {
    if (sentence.length <= max) push(sentence);
    else for (let i = 0; i < sentence.length; i += max) push(sentence.slice(i, i + max));
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks;
}
