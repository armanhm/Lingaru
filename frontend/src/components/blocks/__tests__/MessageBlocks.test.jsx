import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("../../AudioPlayButton", () => ({ default: () => null }));

import MessageBlocks from "../MessageBlocks";
import { RENDERERS } from "../renderers";

const VOCAB = { type: "vocab_card", french: "la boulangerie", english: "the bakery" };

describe("MessageBlocks", () => {
  it("renders nothing for no blocks or a value that is not a list", () => {
    for (const blocks of [undefined, null, [], "vocab", { type: "vocab_card" }]) {
      const { container, unmount } = render(<MessageBlocks blocks={blocks} />);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });

  it("renders each known block with its renderer, in order", () => {
    render(
      <MessageBlocks
        blocks={[VOCAB, { type: "vocab_card", french: "le pain", english: "the bread" }]}
      />,
    );
    const first = screen.getByText("la boulangerie");
    const second = screen.getByText("le pain");
    expect(screen.getByText("the bakery")).toBeInTheDocument();
    expect(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("silently skips an unknown block type and a block that is not an object", () => {
    render(<MessageBlocks blocks={[{ type: "hologram", x: 1 }, null, VOCAB]} />);
    expect(screen.getByText("la boulangerie")).toBeInTheDocument();
  });

  it("renders an empty wrapper, not an error, when every block is unknown", () => {
    const { container } = render(<MessageBlocks blocks={[{ type: "hologram" }]} />);
    expect(container.firstChild.childElementCount).toBe(0);
  });

  it("registers the block types the backend emits", () => {
    expect(Object.keys(RENDERERS).sort()).toEqual(
      ["action", "audio", "conjugation_table", "expression", "feature_widget", "quiz", "vocab_card"],
    );
  });
});
