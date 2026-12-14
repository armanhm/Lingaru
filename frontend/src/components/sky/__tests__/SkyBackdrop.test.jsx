import { describe, it, expect, vi } from "vitest";
import { render } from "@testing-library/react";

const sky = vi.hoisted(() => ({ value: { phase: "day", weather: "clear", dark: false } }));
vi.mock("../../../contexts/SkyContext", () => ({ useSky: () => sky.value }));

import SkyBackdrop from "../SkyBackdrop";

describe("SkyBackdrop", () => {
  it("is aria-hidden and shows no stars by day", () => {
    sky.value = { phase: "day", weather: "clear", dark: false };
    const { container } = render(<SkyBackdrop />);
    expect(container.firstChild).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelectorAll("[data-star]")).toHaveLength(0);
  });

  it("shows six stars at night", () => {
    sky.value = { phase: "night", weather: "clear", dark: true };
    const { container } = render(<SkyBackdrop />);
    expect(container.querySelectorAll("[data-star]")).toHaveLength(6);
  });

  it("draws the glow with the glow opacity variable", () => {
    sky.value = { phase: "day", weather: "clear", dark: false };
    const { container } = render(<SkyBackdrop />);
    expect(container.querySelector("[data-glow]").style.opacity).toBe("var(--sky-glow-opacity)");
  });

  // A soft hill, not a flat band with a hard top edge.
  it("draws the ground as one blurred ellipse", () => {
    sky.value = { phase: "day", weather: "clear", dark: false };
    const { container } = render(<SkyBackdrop />);
    const ground = container.querySelectorAll("[data-ground]");
    expect(ground).toHaveLength(1);
    expect(ground[0]).toHaveClass("rounded-[50%]");
    expect(ground[0].style.filter).toMatch(/^blur\(\d+px\)$/);
    expect(ground[0].style.background).toBe("var(--sky-ground)");
  });
});
