import { Sheet, SheetLine, SheetBlock, Label, Mark, RuledList } from "../../components/ui";

const MARKS = [
  { word: "TB", name: "First quiz", detail: "12 Nov.", earned: true },
  { word: "20/20", name: "Perfect score", detail: "21 Nov.", earned: true },
  { word: "7 j.", name: "Week warrior", detail: "4 of 7 days", earned: false },
  { word: "50", name: "Quiz master", detail: "12 of 50 quizzes", earned: false },
  { word: "Oral", name: "Conversationalist", detail: "3 of 10 talks", earned: false },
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
        Sheet, SheetLine, Label, Mark and RuledList. Everything sits on the 32 px lines.
      </p>
      <div className="overflow-hidden rounded-2xl border border-line">
        <Sheet>
          <SheetLine>&nbsp;</SheetLine>
          <SheetLine note="dim. 29 nov.">A line with a margin note</SheetLine>
          <SheetLine>A line without a note</SheetLine>
          <SheetLine lines={2} className="font-editorial text-[40px] leading-[64px] text-accent-strong">
            A title on two lines
          </SheetLine>
          <SheetLine>&nbsp;</SheetLine>
          <SheetBlock lines={3}>
            <Label
              items={[
                { caption: "Total XP", value: "12 345", detail: "this week 90" },
                { caption: "Streak", value: "6 days", detail: "longest 14" },
                { caption: "Level", value: "Apprenti", detail: "next at 1 500" },
              ]}
            />
          </SheetBlock>
          <SheetLine>&nbsp;</SheetLine>
          <SheetBlock lines={4}>
            <div className="grid grid-cols-3 gap-x-2 md:grid-cols-5">
              {MARKS.map((m) => (
                <Mark key={m.name} {...m} />
              ))}
            </div>
          </SheetBlock>
          <SheetLine>&nbsp;</SheetLine>
          <RuledList rows={RANKS} label="This week" selfLabel="you" />
          <SheetLine>&nbsp;</SheetLine>
        </Sheet>
      </div>
    </section>
  );
}
