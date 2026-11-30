import { useId } from "react";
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
} from "../../components/ui";

const MARKS = [
  { word: "TB", name: "First quiz", detail: "12 Nov.", earned: true },
  { word: "20/20", name: "Perfect score", detail: "21 Nov.", earned: true },
  { word: "7 j.", name: "Week warrior", detail: "4 of 7 days", earned: false },
  { word: "50", name: "Quiz master", detail: "12 of 50 quizzes", earned: false },
  { word: "Oral", name: "Good talker", detail: "3 of 10 talks", earned: false },
];

const RANKS = [
  { rank: 1, name: "Camille", value: "2 340 XP" },
  { rank: 2, name: "Arman", value: "1 240 XP", isSelf: true },
  { rank: 3, name: "Marie-Charlotte de Montmorency", value: "12 345 XP" },
];

export function CahierSection() {
  return (
    <section className="mb-8">
      <h3 className="text-h3 text-fg">Cahier</h3>
      <p className="mb-3 text-small text-fg-3">
        Sheet, SheetLine, SheetTitle, SheetHeading, SheetGap, MarginNote, Label, Mark and RuledList. Everything
        sits on the 32 px lines.
      </p>
      <div className="overflow-hidden rounded-2xl border border-line">
        <Sheet>
          <SheetGap />
          <SheetLine note={<MarginNote lang="fr" full="dim. 29 nov." short="29/11" />}>
            A line with a margin note (short on phones)
          </SheetLine>
          <SheetLine>A line without a note</SheetLine>
          <SheetTitle>A title on two lines</SheetTitle>
          <SheetGap />
          <SheetHeading note={<MarginNote full="2 of 5" short="2/5" srText="2 of 5 earned" />}>
            A section heading
          </SheetHeading>
          <SheetLine>
            <a href="#cahier" className={`sheet-hit text-accent-strong underline ${SHEET_FOCUS}`}>
              A link with the sheet's focus ring
            </a>
          </SheetLine>
          <SheetGap lines={2} />
          <SheetBlock lines={3}>
            <Label
              items={[
                { caption: "Total XP", value: "12 345", detail: "this week 90" },
                { caption: "Streak", value: "6 days", detail: "longest 14" },
                { caption: "Level", value: "Apprenti", detail: "next at 1 500" },
              ]}
            />
          </SheetBlock>
          <SheetGap />
          <SheetBlock lines={4}>
            <div className="grid grid-cols-3 gap-x-2 md:grid-cols-5">
              {MARKS.map((m) => (
                <Mark key={m.name} {...m} />
              ))}
            </div>
          </SheetBlock>
          <SheetGap />
          <RuledList rows={RANKS} label="This week" selfLabel="you" />
          <SheetGap />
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
