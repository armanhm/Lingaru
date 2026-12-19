import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";

import { YouPanel } from "../YouPanel";
import { YOU_PANEL } from "../styles";

describe("YouPanel", () => {
  it("is a glass section named by its h2, with its note and description", () => {
    render(
      <YouPanel title="Ranking" note="all time" description="The ten best learners">
        <p>Camille</p>
      </YouPanel>,
    );
    const section = screen.getByRole("region", { name: "Ranking" });
    expect(section.tagName).toBe("SECTION");
    expect(section).toHaveClass("glass");
    expect(within(section).getByRole("heading", { level: 2, name: "Ranking" })).toBeInTheDocument();
    expect(within(section).getByText("all time")).toBeInTheDocument();
    expect(within(section).getByText("The ten best learners")).toBeInTheDocument();
    expect(within(section).getByText("Camille")).toBeInTheDocument();
  });

  it("takes the heading id it is given", () => {
    render(<YouPanel title="Recent XP" titleId="you-history" />);
    expect(screen.getByRole("heading", { level: 2 })).toHaveAttribute("id", "you-history");
    expect(screen.getByRole("region", { name: "Recent XP" })).toHaveAttribute("aria-labelledby", "you-history");
  });

  it("shares its classes with plain You panels", () => {
    expect(YOU_PANEL).toBe("glass rounded-panel px-5 py-5 sm:px-6");
  });
});
