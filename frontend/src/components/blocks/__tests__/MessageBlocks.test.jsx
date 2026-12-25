import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import * as Sentry from "@sentry/react";
import i18n from "../../../i18n";
import en from "../../../locales/en.json";
import fr from "../../../locales/fr.json";

vi.mock("../../AudioPlayButton", () => ({ default: () => null }));

vi.mock("@sentry/react", () => ({ captureException: vi.fn(), getClient: vi.fn() }));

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

describe("MessageBlocks: a card that breaks", () => {
  // An object where a text belongs: React throws while it draws the card.
  const BROKEN = { ...VOCAB, french: { fr: "le secret" } };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await i18n.changeLanguage("en");
  });

  it.each([["en", en], ["fr", fr]])("says so in its place and keeps the other cards (%s)", async (lng, copy) => {
    await i18n.changeLanguage(lng);
    render(<MessageBlocks blocks={[BROKEN, VOCAB]} />);
    expect(copy.common.cardError).toBeTruthy();
    expect(screen.getByText(copy.common.cardError)).toBeInTheDocument();
    expect(screen.getByText("la boulangerie")).toBeInTheDocument();
  });

  it("reports the error once, with the component stack and nothing of the card", () => {
    Sentry.getClient.mockReturnValue({});
    render(<MessageBlocks blocks={[BROKEN, VOCAB]} />);
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    const [error, context] = Sentry.captureException.mock.calls[0];
    expect(context).toEqual({ extra: { componentStack: expect.any(String) } });
    expect(`${error.message} ${JSON.stringify(context)}`).not.toContain("secret");
  });

  // Another conversation puts its own cards in the same places (pages/AgentRun.jsx).
  it("its line goes when another card takes the place, not when the same one is drawn again", () => {
    Sentry.getClient.mockReturnValue({});
    const line = () => screen.queryByText(en.common.cardError);
    const { rerender } = render(<MessageBlocks blocks={[BROKEN]} />);
    rerender(<MessageBlocks blocks={[BROKEN]} />);
    expect(line()).toBeInTheDocument();
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    rerender(<MessageBlocks blocks={[VOCAB]} />);
    expect(line()).toBeNull();
    expect(screen.getByText("la boulangerie")).toBeInTheDocument();
  });
});
