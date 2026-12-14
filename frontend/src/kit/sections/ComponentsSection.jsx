import { Button, Field, Input } from "../../components/ui";
import { ButtonSection, Group, Labelled, SurfaceSection } from "./GallerySections";
import { FormSection } from "./GalleryForms";
import { OverlaySection, TabsProgressSection } from "./GalleryOverlays";
import { CahierSection, CoverSection, PostcardSection, ReadingSection, ShelfSection } from "./GalleryCahier";
import { IconsSection, PillSection } from "./GalleryIcons";

// Hover and focus drawn still, so every state shows at once; the real
// controls on the board still react to the pointer and the keyboard.
const HOVER_LIKE = {
  primary: "bg-accent-strong!",
  secondary: "bg-(--pp-card)!",
  quiet: "bg-(--glass-fill)! text-fg!",
  danger: "bg-card!",
};
const FOCUS_LIKE = "ring-2 ring-accent ring-offset-2 ring-offset-canvas";

function StatesSection() {
  return (
    <>
      {Object.keys(HOVER_LIKE).map((variant) => (
        <Group key={variant} title={`Button ${variant}: states`}>
          <Labelled label="default"><Button variant={variant}>Continue</Button></Labelled>
          <Labelled label="hover"><Button variant={variant} className={HOVER_LIKE[variant]}>Continue</Button></Labelled>
          <Labelled label="focus"><Button variant={variant} className={FOCUS_LIKE}>Continue</Button></Labelled>
          <Labelled label="disabled"><Button variant={variant} disabled>Continue</Button></Labelled>
          <Labelled label="loading"><Button variant={variant} loading>Saving</Button></Labelled>
        </Group>
      ))}
      <Group title="Input: states">
        <Field label="Default" className="w-56"><Input placeholder="Type in French" /></Field>
        <Field label="Focus" className="w-56"><Input className={FOCUS_LIKE} defaultValue="j'ai mangé" /></Field>
        <Field label="Disabled" className="w-56"><Input disabled defaultValue="Locked" /></Field>
        <Field label="Error" error="Nearly. One word to check." className="w-56"><Input defaultValue="j'ai mange" /></Field>
      </Group>
    </>
  );
}

/** Every kit component, in its states, on the current sky. */
export function ComponentsSection() {
  return (
    <div className="glass rounded-panel p-6">
      <StatesSection />
      <ButtonSection />
      <SurfaceSection />
      <FormSection />
      <TabsProgressSection />
      <OverlaySection />
      <CahierSection />
      <ReadingSection />
      <IconsSection />
      <CoverSection />
      <ShelfSection />
      <PostcardSection />
      <PillSection />
    </div>
  );
}
