// The frames worth looking at: every scene at its last frame, when all has settled, and
// a question also just before its answer.
export function stillFrames({ scenes }) {
  return scenes.flatMap(({ index, type, from, frames, answerFrom }) => {
    const name = `${String(index + 1).padStart(2, "0")}-${type}`;
    const settled = from + frames - 1;
    return answerFrom === undefined
      ? [{ name, frame: settled }]
      : [
          { name, frame: from + answerFrom - 1 },
          { name: `${name}-answer`, frame: settled },
        ];
  });
}
