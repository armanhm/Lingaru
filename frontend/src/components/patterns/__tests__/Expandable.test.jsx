import { afterEach, beforeEach, describe, it, expect } from "vitest";
import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";

import { Expandable } from "..";

const WORDS = ["un", "deux", "trois", "quatre", "cinq", "six"];

function Words(props) {
  return (
    <Expandable
      items={WORDS}
      limit={3}
      as="ol"
      listProps={{ "aria-label": "Words" }}
      renderItem={(word, { hidden }) => (
        <li key={word} hidden={hidden}>
          <button type="button">{word}</button>
        </li>
      )}
      {...props}
    />
  );
}

const item = (word) => screen.getByRole("button", { name: word, hidden: true }).closest("li");

beforeEach(async () => {
  await i18n.changeLanguage("en");
});

describe("Expandable by items", () => {
  it("shows the first K, keeps the rest mounted but hidden, and says how to see them", () => {
    render(<Words />);
    for (const word of ["un", "deux", "trois"]) expect(item(word)).not.toHaveAttribute("hidden");
    for (const word of ["quatre", "cinq", "six"]) expect(item(word)).toHaveAttribute("hidden");
    const toggle = screen.getByRole("button", { name: "Show more" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    const list = screen.getByRole("list", { name: "Words" });
    expect(list.id).not.toBe("");
    expect(list).toHaveAttribute("role", "list");
    expect(toggle).toHaveAttribute("aria-controls", list.id);
  });

  it("opens to all, then closes again; focus stays on the toggle", async () => {
    const user = userEvent.setup();
    render(<Words />);
    const toggle = screen.getByRole("button", { name: "Show more" });
    await user.click(toggle);
    for (const word of WORDS) expect(item(word)).not.toHaveAttribute("hidden");
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveAccessibleName("Show less");
    expect(toggle).toHaveFocus();
    await user.click(toggle);
    expect(item("six")).toHaveAttribute("hidden");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveFocus();
  });

  it("names the toggle from the counts it is given", () => {
    render(<Words moreLabel={(total, hidden) => `Show all ${total} (${hidden} more)`} />);
    expect(screen.getByRole("button", { name: "Show all 6 (3 more)" })).toBeInTheDocument();
  });

  it("has no toggle when everything already shows", () => {
    render(<Words limit={6} />);
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
    for (const word of WORDS) expect(item(word)).not.toHaveAttribute("hidden");
  });

  it("takes the page's own rule for what shows while closed", () => {
    render(<Words shown={(word) => word.length > 4} />);
    expect(item("trois")).not.toHaveAttribute("hidden");
    expect(item("quatre")).not.toHaveAttribute("hidden");
    expect(item("un")).toHaveAttribute("hidden");
    expect(screen.getByRole("button", { name: "Show more" })).toBeInTheDocument();
  });

  it("never hides the item that has focus", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Words open onOpenChange={() => {}} />);
    await user.click(screen.getByRole("button", { name: "cinq" }));
    expect(screen.getByRole("button", { name: "cinq" })).toHaveFocus();
    // The page closes it (or its rule changes) while focus is in item five.
    rerender(<Words open={false} onOpenChange={() => {}} />);
    expect(item("cinq")).not.toHaveAttribute("hidden");
    expect(item("six")).toHaveAttribute("hidden");
    expect(screen.getByRole("button", { name: "cinq" })).toHaveFocus();
  });

  it("can be held by the page (open and onOpenChange)", async () => {
    const user = userEvent.setup();
    const seen = [];
    render(<Words open={false} onOpenChange={(next) => seen.push(next)} />);
    await user.click(screen.getByRole("button", { name: "Show more" }));
    expect(seen).toEqual([true]);
  });

  it("says Show more and Show less in French too", async () => {
    await i18n.changeLanguage("fr");
    render(<Words />);
    expect(screen.getByRole("button", { name: "Afficher plus" })).toBeInTheDocument();
  });
});

// jsdom lays nothing out: the clamp reports its content's height, the probe
// the clamp's own.
function heights({ content, clamp }) {
  const define = (name, get) => Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get });
  define("scrollHeight", function () {
    return this.hasAttribute("data-expandable-clamp") ? content : 0;
  });
  // The probe that turns the clamp's CSS length into pixels.
  define("offsetHeight", function () {
    return this.hasAttribute("data-expandable-probe") ? clamp : 0;
  });
  return () => {
    delete HTMLElement.prototype.scrollHeight;
    delete HTMLElement.prototype.offsetHeight;
  };
}

describe("Expandable by height", () => {
  let restore = () => {};
  afterEach(() => restore());

  function Text({ children = <p>Le marché ouvre tôt.</p> }) {
    return (
      <Expandable maxHeight="20rem" lessLabel="Show less of the text">
        {children}
      </Expandable>
    );
  }

  it("leaves short content alone: no clamp, no fade, no toggle", () => {
    restore = heights({ content: 200, clamp: 320 });
    const { container } = render(<Text />);
    const clamp = container.querySelector("[data-expandable-clamp]");
    expect(clamp.className).not.toMatch(/mask|overflow-hidden/);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows a block only a few lines too tall whole, rather than hide those lines behind a toggle", () => {
    restore = heights({ content: 380, clamp: 320 });
    const { container } = render(<Text />);
    const clamp = container.querySelector("[data-expandable-clamp]");
    expect(clamp.style.maxHeight).toBe("");
    expect(clamp.className).not.toMatch(/mask|overflow-hidden/);
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("clamps long content with a colourless fade, and opens and closes it", async () => {
    restore = heights({ content: 900, clamp: 320 });
    const user = userEvent.setup();
    const { container } = render(<Text />);
    const clamp = container.querySelector("[data-expandable-clamp]");
    expect(clamp.style.maxHeight).toBe("20rem");
    // The fade is a mask on this block alone: it has no colour of its own.
    expect(clamp.className).toMatch(/mask-/);
    expect(clamp.className).toContain("overflow-hidden");
    expect(clamp.className).not.toMatch(/(^|\s)(bg-|from-|to-)/);
    const toggle = screen.getByRole("button", { name: "Show more" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveAttribute("aria-controls", clamp.id);

    await user.click(toggle);
    expect(clamp.style.maxHeight).toBe("");
    expect(clamp.className).not.toMatch(/mask-/);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveAccessibleName("Show less of the text");

    await user.click(toggle);
    expect(clamp.style.maxHeight).toBe("20rem");
  });

  it("opens when focus moves into the part the clamp hides", () => {
    restore = heights({ content: 900, clamp: 320 });
    const { container } = render(
      <Text>
        <p>Début</p>
        <a href="#fin">La fin</a>
      </Text>,
    );
    const clamp = container.querySelector("[data-expandable-clamp]");
    clamp.getBoundingClientRect = () => ({ top: 0, bottom: 320, left: 0, right: 600, height: 320, width: 600 });
    const link = screen.getByRole("link", { name: "La fin" });
    link.getBoundingClientRect = () => ({ top: 860, bottom: 880, left: 0, right: 80, height: 20, width: 80 });
    act(() => link.focus());
    expect(clamp.style.maxHeight).toBe("");
    expect(screen.getByRole("button", { name: "Show less of the text" })).toHaveAttribute("aria-expanded", "true");
  });

  it("the toggle has the glass focus ring and its chevron turns without motion when motion is reduced", () => {
    restore = heights({ content: 900, clamp: 320 });
    render(<Text />);
    const toggle = screen.getByRole("button", { name: "Show more" });
    expect(toggle.className).toContain("focus-visible:ring-offset-canvas");
    const chevron = within(toggle).getByTestId("expandable-chevron");
    expect(chevron.getAttribute("class")).toContain("motion-reduce:transition-none");
  });
});
