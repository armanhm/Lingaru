import { useId, useState } from "react";
import {
  Sheet,
  SheetLine,
  SheetBlock,
  SheetTitle,
  SheetHeading,
  SheetGap,
  MarginNote,
  SHEET_FOCUS,
  Label,
  Mark,
  RuledList,
  Cover,
  CoverField,
  CoverButton,
  CoverLink,
  NotebookCover,
  Shelf,
  Postcard,
  Prose,
  Example,
  TranslationToggle,
  ReadingMarkdown,
} from "../../components/ui";
import AudioPlayButton from "../../components/AudioPlayButton";
import { coverColor } from "../../lib/coverColor";

const MARKS = [
  { word: "TB", name: "First quiz", detail: "12 Nov.", earned: true },
  { word: "20/20", name: "Perfect score", detail: "21 Nov.", earned: true },
  { word: "7 j.", name: "Week warrior", detail: "4 of 7 days", earned: false },
  { word: "50", name: "Quiz master", detail: "12 of 50 quizzes", earned: false },
  { word: "Oral", name: "Good talker", detail: "3 of 10 talks", earned: false },
];

const RANKS = [
  { rank: 1, name: "Julien", value: "2 340 XP" },
  { rank: 2, name: "Camille", value: "1 240 XP", isSelf: true },
  { rank: 3, name: "Marie-Charlotte de Montmorency", value: "12 345 XP" },
];

export function CahierSection() {
  return (
    <section className="mb-8">
      <h3 className="text-h3 text-fg">Cahier</h3>
      <p className="mb-3 text-small text-fg-3">
        Sheet, SheetLine, SheetTitle, SheetHeading, SheetGap, MarginNote, Label, Mark and RuledList. The sheet is one
        clean page on the canvas, with a pale margin line and notes in red pen beside what they belong to.
      </p>
      <div className="overflow-hidden rounded-2xl border border-line">
        <Sheet>
          <SheetLine note={<MarginNote lang="fr" full="dim. 29 nov." short="29/11" />}>
            A line with a note beside it (short on phones)
          </SheetLine>
          <SheetTitle>A page title</SheetTitle>
          <SheetBlock>
            <Label
              items={[
                { caption: "Total XP", value: "12 345", detail: "this week 90" },
                { caption: "Streak", value: "6 days", detail: "longest 14" },
                { caption: "Level", value: "Apprenti", detail: "next at 1 500" },
              ]}
            />
          </SheetBlock>
          <SheetGap />
          <SheetHeading note={<MarginNote full="2 of 5" short="2/5" srText="2 of 5 earned" />}>
            A section heading
          </SheetHeading>
          <SheetBlock>
            <div className="grid grid-cols-3 gap-x-2 md:grid-cols-5">
              {MARKS.map((m) => (
                <Mark key={m.name} {...m} />
              ))}
            </div>
          </SheetBlock>
          <SheetLine className="mt-2">
            <a href="#cahier" className={`sheet-hit text-accent-strong underline ${SHEET_FOCUS}`}>
              A link with the sheet's focus ring
            </a>
          </SheetLine>
          <SheetGap />
          <SheetHeading note="this week">A ranking</SheetHeading>
          <RuledList rows={RANKS} label="This week" selfLabel="you" />
        </Sheet>
      </div>
    </section>
  );
}

// The real Cover at half size: it is laid out at 640 by 826 px (the notebook
// and the canvas around it) and scaled, so the preview is the component and
// not a picture. `inert` keeps the copy out of the tab order; `min-h-0` on
// its `main` stops the page-high cover from filling the window. Its breakpoint
// follows the window, so below 768 px the preview shows the phone cover.
const READING_MD = `A paragraph with **a key word** and \`code\`.

- one
- two

| Person | Present |
| --- | --- |
| je | parle |
| tu | parles |
`;

export function ReadingSection() {
  return (
    <section id="reading" className="mb-8">
      <h3 className="text-h3 text-fg">Reading</h3>
      <p className="mb-3 text-small text-fg-3">
        Prose, Example, TranslationToggle, ReadingMarkdown and AudioPlayButton, for lessons, grammar topics and the
        dictionary.
      </p>
      <div className="overflow-hidden rounded-2xl border border-line">
        <Sheet>
          <SheetHeading>Reading</SheetHeading>
          <SheetBlock>
            <Prose>
              Prose keeps lines to 70 characters, so a long paragraph stays easy to follow from one line to the next,
              on a wide screen as on a narrow one.
            </Prose>
            <div className="mt-3 flex items-start gap-2">
              <Example text="Je voudrais un café, s'il vous plaît." translation="I would like a coffee, please." lang="fr" />
              <AudioPlayButton text="Je voudrais un café, s'il vous plaît." />
            </div>
            <TranslationToggle>Good morning, how are you?</TranslationToggle>
            <ReadingMarkdown>{READING_MD}</ReadingMarkdown>
          </SheetBlock>
        </Sheet>
      </div>
    </section>
  );
}

export function CoverSection() {
  const id = useId();
  return (
    <section className="mb-8">
      <h3 className="text-h3 text-fg">Cover</h3>
      <p className="mb-3 text-small text-fg-3">
        Cover, CoverField, CoverButton and CoverLink at half size. The cover and its label are the same by day and
        by night; only the canvas around the notebook follows the theme. Below the md width the cover fills the
        screen instead.
      </p>
      <div className="overflow-hidden rounded-2xl border border-line" style={{ width: 320, height: 413 }}>
        <div
          inert
          className="[&>main]:min-h-0!"
          style={{ width: 640, height: 826, transform: "scale(0.5)", transformOrigin: "top left" }}
        >
          <Cover
            tagline="Your language notebook."
            footer={<CoverLink to="/register">New here? Start a notebook</CoverLink>}
          >
            <CoverField id={`${id}-user`} label="Username" defaultValue="camille" readOnly />
            <CoverField id={`${id}-pass`} label="Password" type="password" defaultValue="notebook" readOnly />
            <CoverButton type="button">Open my notebook</CoverButton>
          </Cover>
        </div>
      </div>
    </section>
  );
}

// Real topics from the seed data, with progress from untouched to finished,
// one long French name and one topic whose two names are the same.
const NOTEBOOKS = [
  { id: 1, fr: "Les médias et l'actualité", en: "Media and current affairs", lessons: 3, done: 3 },
  { id: 2, fr: "Les émotions et les sentiments", en: "Emotions and feelings", lessons: 3, done: 1 },
  { id: 3, fr: "Le caractère et la personnalité", en: "Character and personality", lessons: 3, done: 0 },
  { id: 4, fr: "L'argent, la banque et le budget", en: "Money, banking and budget", lessons: 3, done: 2 },
  { id: 5, fr: "Le logement : louer, acheter", en: "Housing: renting, buying", lessons: 3, done: 0 },
  { id: 6, fr: "Le monde du travail", en: "The job market", lessons: 3, done: 0 },
  { id: 7, fr: "Les institutions européennes et la vie politique du pays", en: "European institutions and politics", lessons: 4, done: 1 },
  { id: 8, fr: "Café", en: "Café", lessons: 1, done: 1 },
];

export function ShelfSection() {
  return (
    <section className="mb-8">
      <h3 className="text-h3 text-fg">Shelf</h3>
      <p className="mb-3 text-small text-fg-3">
        Shelf and NotebookCover. Each topic is a notebook in its own fixed colour, the same by day and by night;
        the progress is written in red pen on the label (2/3, then the teacher&apos;s Vu). Covers lie on the canvas:
        no shadow, a quiet outline on hover, the accent ring on focus.
      </p>
      <Shelf label="Topics">
        {NOTEBOOKS.map((n) => (
          <NotebookCover
            key={n.id}
            to="#shelf"
            title={n.fr}
            subtitle={n.en}
            meta={n.lessons === 1 ? "1 lesson" : `${n.lessons} lessons`}
            done={n.done}
            total={n.lessons}
            colorKey={coverColor(n.id)}
          />
        ))}
      </Shelf>
    </section>
  );
}

export function PostcardSection() {
  const [open, setOpen] = useState(false);
  return (
    <section className="mb-8">
      <h3 className="text-h3 text-fg">Postcard</h3>
      <p className="mb-3 text-small text-fg-3">
        A flat card on the desk: the word on the left, a thin divider, the red dashed stamp on the right. No shadow,
        no lines on the paper. &quot;More details&quot; turns it over in place; the button keeps focus.
      </p>
      <div className="grid max-w-3xl grid-cols-1 items-start gap-4 md:grid-cols-2">
        <Postcard
          title="la voiture"
          summary="the car"
          stamp="Mot"
          stampLabel="Word"
          back={<Example text="La voiture roule vite." lang="fr" />}
          expanded={open}
          onToggle={() => setOpen(!open)}
        />
        <Postcard title="Le saviez-vous ?" summary="The Eiffel Tower grows in summer." stamp="Culture" stampLabel="Culture" />
      </div>
    </section>
  );
}
