import CardBoundary from "./CardBoundary";
import { RENDERERS } from "./renderers";

export default function MessageBlocks({ blocks }) {
  if (!Array.isArray(blocks) || blocks.length === 0) return null;

  return (
    <div className="mt-3 space-y-2.5">
      {blocks.map((block, i) => {
        const Renderer = RENDERERS[block?.type];
        if (!Renderer) return null;
        return (
          <CardBoundary key={i} card={block}>
            <Renderer block={block} />
          </CardBoundary>
        );
      })}
    </div>
  );
}
