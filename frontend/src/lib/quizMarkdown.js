/**
 * Split an assistant message into [{type:"prose"|"quiz", content}] segments
 * so the renderer can pipe each through the right component.
 *
 * Recognised fenced block: ```quiz ... ```
 *
 * If a ```quiz block doesn't parse as valid JSON, it's treated as prose so
 * the user still sees something instead of an empty card.
 */
export function splitChatMessage(content) {
  if (!content) return [];
  const re = /```quiz\s*\n([\s\S]*?)```/g;
  const segments = [];
  let last = 0;
  let match;
  while ((match = re.exec(content)) !== null) {
    if (match.index > last) {
      segments.push({ type: "prose", content: content.slice(last, match.index) });
    }
    const data = parseQuiz(match[1]);
    if (data) {
      segments.push({ type: "quiz", data });
    } else {
      // Fallback: leave raw text in place so user sees something rather than nothing.
      segments.push({ type: "prose", content: match[0] });
    }
    last = match.index + match[0].length;
  }
  if (last < content.length) {
    segments.push({ type: "prose", content: content.slice(last) });
  }
  // If we never found a quiz block, return the whole thing as one prose segment.
  if (segments.length === 0) {
    segments.push({ type: "prose", content });
  }
  return segments;
}

/** Try to parse the JSON; tolerate trailing whitespace, BOM, or single quotes. */
export function parseQuiz(raw) {
  if (!raw) return null;
  let txt = raw.trim();
  // Strip BOM if present
  if (txt.charCodeAt(0) === 0xfeff) txt = txt.slice(1);
  try {
    const data = JSON.parse(txt);
    if (!data || !Array.isArray(data.questions) || data.questions.length === 0) return null;
    // Normalise: every question must have options[] + correct number + question string
    for (const q of data.questions) {
      if (typeof q.question !== "string") return null;
      if (!Array.isArray(q.options) || q.options.length < 2) return null;
      if (typeof q.correct !== "number" || q.correct < 0 || q.correct >= q.options.length) return null;
    }
    return data;
  } catch {
    return null;
  }
}
