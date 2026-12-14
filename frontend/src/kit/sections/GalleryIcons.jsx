import * as icons from "../../components/icons";
import { LearningLanguageFlag } from "../../components/ui/LearningLanguageFlag";

const ENTRIES = Object.entries(icons);
// Icons drawn with their one stroke in the red pen, to show the single-colour form.
const MONO_ROW = ["TodayIcon", "NotesIcon", "TopicsIcon", "AssistantIcon", "ProgressIcon", "PronunciationIcon", "GamesIcon", "ExamIcon"];

export function IconsSection() {
  return (
    <section className="mb-8">
      <h3 className="text-h3 text-fg">Icons</h3>
      <p className="mb-3 text-small text-fg-3">
        The {ENTRIES.length} icons of the set, each under its export name, in ink blue at 24 px. The red stroke is the
        pen; it is the one allowed accent.
      </p>
      <ul role="list" className="m-0 grid list-none grid-cols-3 gap-2 p-0 sm:grid-cols-4">
        {ENTRIES.map(([name, Icon]) => (
          <li
            key={name}
            className="flex min-w-0 flex-col items-center gap-1.5 rounded-xl border border-line-soft bg-card px-1 py-3 text-accent"
          >
            <Icon size={24} />
            <span className="max-w-full truncate text-caption text-fg-3">{name}</span>
          </li>
        ))}
      </ul>
      <p className="mb-2 mt-5 text-small text-fg-3">
        <code>mono</code>: a single colour, for a control that is not ink blue (a filled button, a disabled control).
      </p>
      <div className="flex flex-wrap items-center gap-2">
        {MONO_ROW.map((name) => {
          const Icon = icons[name];
          return <Icon key={name} mono size={24} className="text-fg" />;
        })}
        <span className="mx-1 h-6 w-px bg-line" aria-hidden="true" />
        {MONO_ROW.slice(0, 4).map((name) => {
          const Icon = icons[name];
          return (
            <span key={name} className="inline-flex size-11 items-center justify-center rounded-full bg-accent text-on-accent">
              <Icon mono size={20} />
            </span>
          );
        })}
      </div>
    </section>
  );
}

export function PillSection() {
  return (
    <section className="mb-8">
      <h3 className="text-h3 text-fg">Language pill</h3>
      <p className="mb-3 text-small text-fg-3">
        LearningLanguageFlag: the language being learned, as a neutral pill. Its accessible name is "Currently learning
        French"; an unknown code is shown upper-cased.
      </p>
      <div className="flex items-center gap-3">
        <LearningLanguageFlag language="fr" />
        <LearningLanguageFlag language="en" />
        <LearningLanguageFlag language="de" />
      </div>
    </section>
  );
}
