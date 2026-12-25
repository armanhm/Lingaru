export const FPS = 30;
export const MAX_SECONDS = 60;
// With assumed lengths, a video this long may pass the limit when it is spoken.
const NEAR_LIMIT = 57;
export const isNearLimit = ({ seconds }) => seconds > NEAR_LIMIT;

const LINE_PAUSE = Math.round(0.35 * FPS);
const SCENE_PAUSE = Math.round(0.5 * FPS);
// Without a recording, a line is given the time Gemini took for such a line in the pilot, in
// characters a second.
const MIN_LINE_SECONDS = 1.2;
const LONG_LINE = 60;
const SPEED = { question: 9.7, long: 13.4, other: 11.4 };
export function assumedSeconds(text) {
  const kind = text.endsWith("?") ? "question" : text.length > LONG_LINE ? "long" : "other";
  return Math.max(MIN_LINE_SECONDS, text.length / SPEED[kind]);
}

// Rounded up, so a recording is never cut; the first rounding hides floating-point dust.
const toFrames = (seconds) => Math.ceil(Number((seconds * FPS).toFixed(6)));

// Every spoken line of a script, in the order it is said.
export function spokenLines(script) {
  return script.scenes.flatMap((scene) => [...scene.lines, ...(scene.answerLines ?? [])]);
}

// Recordings are matched by position and by text, so a line changed after its recording
// stops the build instead of being spoken with its old words.
function readVoice(script, voice) {
  const texts = spokenLines(script);
  const fail = (i, text, problem) => {
    throw new Error(`${script.slug}: line ${i + 1} ("${text}") ${problem}`);
  };
  texts.forEach((text, i) => {
    const recording = voice.lines[i];
    if (recording?.text !== text) fail(i, text, "has no recording: make the voice again");
    if (!(recording.seconds > 0)) fail(i, text, "has a recording with no length: make the voice again");
  });
  const extra = voice.lines[texts.length];
  if (extra) fail(texts.length, extra.text, "is not in the script: make the voice again");
  return voice.lines;
}

export function buildTimeline(script, voice = null) {
  const recordings = voice && readVoice(script, voice);
  let spoken = 0;
  const time = (text) => {
    const recording = recordings?.[spoken++];
    const seconds = recording?.seconds ?? assumedSeconds(text);
    return { frames: toFrames(seconds), file: recording?.file ?? null };
  };

  let from = 0;
  const scenes = script.scenes.map((scene, index) => {
    const lines = [];
    let cursor = 0;
    const say = (texts) => {
      for (const text of texts) {
        const { frames, file } = time(text);
        lines.push({ text, from: cursor, frames, file });
        cursor += frames + LINE_PAUSE;
      }
    };
    say(scene.lines);
    const answer = {};
    if (scene.type === "question") {
      cursor += toFrames(scene.think);
      answer.answerFrom = cursor;
      say(scene.answerLines);
    }
    const timed = { index, type: scene.type, scene, from, frames: cursor + SCENE_PAUSE, lines, ...answer };
    from += timed.frames;
    return timed;
  });

  const seconds = from / FPS;
  if (seconds > MAX_SECONDS) {
    throw new Error(`${script.slug}: the video is ${seconds.toFixed(1)} s long, the most is ${MAX_SECONDS} s`);
  }
  return { fps: FPS, frames: from, seconds, scenes };
}

// About when a place in a scene's words is said, as a frame of the scene: `offset`
// counts characters in the lines joined by spaces. Good enough to start a movement,
// not to follow the voice word by word.
export function momentOf(lines, offset) {
  let start = 0;
  for (const { text, from, frames } of lines) {
    if (offset <= text.length + start) {
      return Math.round(from + (Math.max(0, offset - start) / text.length) * frames);
    }
    start += text.length + 1;
  }
  const last = lines.at(-1);
  return last.from + last.frames;
}
