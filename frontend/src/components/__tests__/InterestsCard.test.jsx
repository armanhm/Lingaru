import { describe, it, expect, vi, beforeEach } from "vitest";
import userEvent from "@testing-library/user-event";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import i18n from "../../i18n";

vi.mock("../../api/core", () => ({ saveInterests: vi.fn() }));

import InterestsCard from "../core/InterestsCard";
import { saveInterests } from "../../api/core";

beforeEach(async () => {
  saveInterests.mockReset();
  await i18n.changeLanguage("en");
});

describe("InterestsCard", () => {
  it("toggles topics, keeps Save disabled until one is picked and saves the picks", async () => {
    saveInterests.mockResolvedValue({ data: { set: true, topics: [] } });
    const onDone = vi.fn();
    render(<InterestsCard onDone={onDone} />);
    expect(screen.getByText("What do you like to read?")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { pressed: false })).toHaveLength(9);
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Politics" }));
    await userEvent.click(screen.getByRole("button", { name: "Technology" }));
    expect(screen.getByRole("button", { name: "Politics" })).toHaveAttribute("aria-pressed", "true");
    expect(save).toBeEnabled();
    await userEvent.click(screen.getByRole("button", { name: "Politics" }));
    expect(screen.getByRole("button", { name: "Politics" })).toHaveAttribute("aria-pressed", "false");
    await userEvent.click(save);
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(saveInterests).toHaveBeenCalledWith({ picked: ["tech"] });
  });

  it("skips", async () => {
    saveInterests.mockResolvedValue({ data: { set: true, topics: [] } });
    const onDone = vi.fn();
    render(<InterestsCard onDone={onDone} />);
    await userEvent.click(screen.getByRole("button", { name: "Skip" }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(saveInterests).toHaveBeenCalledWith({ skip: true });
  });

  it("shows an alert and stays when saving fails", async () => {
    saveInterests.mockRejectedValue(new Error("x"));
    const onDone = vi.fn();
    render(<InterestsCard onDone={onDone} />);
    await userEvent.click(screen.getByRole("button", { name: "Sport" }));
    await userEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not save that. Try again.");
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Sport" })).toHaveAttribute("aria-pressed", "true");
  });

  it("speaks French in the French interface", async () => {
    await i18n.changeLanguage("fr");
    render(<InterestsCard onDone={() => {}} />);
    expect(screen.getByText("Qu'aimes-tu lire ?")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Économie" })).toHaveAttribute("lang", "fr");
    expect(screen.getByRole("button", { name: "Passer" })).toBeInTheDocument();
  });

  // The topics row scrolls sideways with no visible scrollbar; its right edge
  // fades only while there is more of it to scroll to.
  describe("the topics row", () => {
    const row = () => screen.getByRole("group", { name: "Topics" }).parentElement;
    const size = (el, { scrollWidth, clientWidth, scrollLeft = 0 }) => {
      Object.defineProperty(el, "scrollWidth", { configurable: true, value: scrollWidth });
      Object.defineProperty(el, "clientWidth", { configurable: true, value: clientWidth });
      el.scrollLeft = scrollLeft;
    };

    it("hides its scrollbar and stays scrollable", () => {
      render(<InterestsCard onDone={() => {}} />);
      expect(row()).toHaveClass("overflow-x-auto", "scrollbar-none", "scroll-pr-8");
      const css = readFileSync("src/index.css", "utf8");
      expect(css).toMatch(/\.scrollbar-none\s*\{\s*scrollbar-width:\s*none;\s*\}/);
      expect(css).toMatch(/\.scrollbar-none::-webkit-scrollbar\s*\{\s*display:\s*none;\s*\}/);
      expect(css).toMatch(/\.scroll-more-end\s*\{[^}]*mask-image:\s*linear-gradient\(to right,/);
    });

    it("fades its right edge while there is more to scroll, and not at the end", () => {
      render(<InterestsCard onDone={() => {}} />);
      const el = row();
      size(el, { scrollWidth: 900, clientWidth: 400 });
      fireEvent.scroll(el);
      expect(el).toHaveAttribute("data-more", "true");
      expect(el).toHaveClass("scroll-more-end");

      size(el, { scrollWidth: 900, clientWidth: 400, scrollLeft: 500 });
      fireEvent.scroll(el);
      expect(el).toHaveAttribute("data-more", "false");
      expect(el).not.toHaveClass("scroll-more-end");
    });

    it("does not fade when every topic fits", () => {
      render(<InterestsCard onDone={() => {}} />);
      const el = row();
      size(el, { scrollWidth: 400, clientWidth: 400 });
      fireEvent.scroll(el);
      expect(el).toHaveAttribute("data-more", "false");
      expect(el).not.toHaveClass("scroll-more-end");
    });
  });
});
