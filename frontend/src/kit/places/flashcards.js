// The flashcards page at each moment of a day; the scenes are in
// fixtures/flashcards.js.
export const FLASHCARD_SCREENS = ["day", "new", "last", "done", "waiting", "nothing", "offline"].map((scene) => ({
  id: `flashcards-${scene}`,
  route: `/practice/srs?scene=${scene}`,
  learner: "fr",
}));
