import { useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Postcard } from "./Postcard";

const PICTOGRAPH = /\p{Extended_Pictographic}/u;

function renderCard(props) {
  return render(
    <Postcard title="le chat" summary="the cat" stamp="Mot" stampLabel="Word" back={<p>Back text</p>} onToggle={() => {}} {...props} />,
  );
}

describe("Postcard", () => {
  it("shows the title in the serif face and the summary on the front", () => {
    renderCard();
    expect(screen.getByRole("heading", { name: "le chat" })).toHaveClass("font-editorial");
    expect(screen.getByText("the cat")).toBeInTheDocument();
    expect(screen.queryByText("Back text")).not.toBeInTheDocument();
  });

  it("is a flat sheet with a hairline border: no shadow, no gradient, no ruling", () => {
    const { container } = renderCard();
    const card = container.querySelector("article");
    expect(card).toHaveClass("bg-sheet", "border", "border-line");
    expect(card.className).not.toMatch(/shadow|gradient|bg-\[|repeating/);
    expect(container.querySelector("[style]")).toBeNull();
  });

  it("puts the stamp behind one thin divider, in pen with a dashed frame, named by stampLabel", () => {
    const { container } = renderCard();
    const stamp = screen.getByRole("img", { name: "Word" });
    expect(stamp).toHaveClass("border-dashed", "border-pen", "text-pen", "font-editorial", "italic");
    expect(stamp).toHaveTextContent("Mot");
    expect(container.querySelectorAll("[aria-hidden='true'].bg-line")).toHaveLength(1);
  });

  it("has no stamp and no divider without a stamp", () => {
    const { container } = renderCard({ stamp: undefined, stampLabel: undefined });
    expect(screen.queryByRole("img")).not.toBeInTheDocument();
    expect(container.querySelector(".bg-line")).toBeNull();
  });

  it("turns over in place: aria-expanded, the back replaces the summary, the same button stays", async () => {
    const onToggle = vi.fn();
    const { rerender } = renderCard({ onToggle });
    const button = screen.getByRole("button", { name: "More details" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(button);
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(
      <Postcard title="le chat" summary="the cat" stamp="Mot" stampLabel="Word" back={<p>Back text</p>} expanded onToggle={onToggle} />,
    );
    const same = screen.getByRole("button", { name: "Back to the front" });
    expect(same).toBe(button);
    expect(same).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Back text")).toBeInTheDocument();
    expect(screen.queryByText("the cat")).not.toBeInTheDocument();
  });

  it("keeps focus on the button when it turns over", async () => {
    function Host() {
      const [open, setOpen] = useState(false);
      return <Postcard title="t" summary="s" back={<p>b</p>} expanded={open} onToggle={() => setOpen(!open)} />;
    }
    render(<Host />);
    await userEvent.click(screen.getByRole("button", { name: "More details" }));
    expect(screen.getByRole("button", { name: "Back to the front" })).toHaveFocus();
  });

  it("uses no emoji and no animation", () => {
    const { container } = renderCard();
    expect(container.textContent).not.toMatch(PICTOGRAPH);
    expect(container.innerHTML).not.toMatch(/animate-|transition/);
  });
});
