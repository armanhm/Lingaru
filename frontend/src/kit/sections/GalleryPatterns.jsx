import { Button } from "../../components/ui";
import { PageState } from "../../components/patterns";
import { ExerciseFeedback } from "../../components/patterns/exercise";

// The shared pieces of the page patterns, straight on the current sky: the
// states (PageState) where a page puts them, and an exercise's feedback in
// its card. The board shows them in place; the pilots' frames show them in
// their pages (add &api=wait or &api=fail to a frame's address).

function Place({ title, children }) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <h4 className="m-0 text-small font-semibold text-fg">{title}</h4>
      {children}
    </div>
  );
}

// An exercise card's look, without its id (the board shows two of them).
const CARD = "glass mx-auto w-full max-w-[560px] rounded-panel px-5 py-8 text-center sm:px-9";

export function PatternPiecesSection() {
  const retry = () => {};
  return (
    <div className="grid gap-8 lg:grid-cols-3">
      <Place title="On the sky">
        <PageState kind="loading" message="Loading grammar topics…" />
        <PageState kind="empty" message="No topics match these filters." action={<Button variant="secondary">Show all</Button>} />
        <PageState kind="error" message="We could not load the topics." onRetry={retry} />
      </Place>
      <Place title="Inside a glass panel">
        <div className="glass flex flex-col gap-5 rounded-panel px-5 py-5 sm:px-6">
          <PageState kind="loading" on="panel" />
          <PageState kind="empty" on="panel" message="No notes yet. Add one above." />
          <PageState kind="error" on="panel" message="Your cards could not load." onRetry={retry} />
        </div>
      </Place>
      <Place title="On the reading sheet">
        <div className="flex flex-col gap-5 rounded-panel border border-(--glass-edge) bg-(--sheet-fill) px-5 py-5 sm:px-6">
          <PageState kind="loading" on="panel" message="Loading the article…" />
          <PageState kind="error" on="panel" message="We could not load this article." onRetry={retry} />
        </div>
      </Place>
      <Place title="Exercise feedback: right">
        <div className={CARD}>
          <p lang="fr" className="m-0 text-h3 text-fg">la gare</p>
          <ExerciseFeedback correct expected="the station" lang="en" />
        </div>
      </Place>
      <Place title="Exercise feedback: right, with the accents to add">
        <div className={CARD}>
          <p lang="fr" className="m-0 text-h3 text-fg">je ___ un colis (recevoir)</p>
          <ExerciseFeedback correct given="recois" spelling="reçois" lang="fr" />
        </div>
      </Place>
      <Place title="Exercise feedback: wrong, with a why">
        <div className={CARD}>
          <p lang="fr" className="m-0 text-h3 text-fg">je ___ du pain</p>
          <ExerciseFeedback given="je achète" expected="j'achète" why="Before a vowel, je becomes j'." lang="fr" />
        </div>
      </Place>
    </div>
  );
}

export default PatternPiecesSection;
