/** The line under a chat quiz's score: a key of `chat.quiz.result`. */
export function resultKey(percent) {
  if (percent === 100) return "perfect";
  if (percent >= 80) return "great";
  return percent >= 50 ? "fair" : "low";
}
