import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import { HelpPanel } from "../HelpPanel";
import { HELP } from "../../../test/trainingData";

const screenIs = (wide) => {
  window.matchMedia = vi.fn((query) => ({
    matches: wide,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
};

afterEach(async () => {
  delete window.matchMedia;
  await i18n.changeLanguage("en");
});

describe("HelpPanel", () => {
  it("is open beside the task, with the tips and the openings, the phrases closed by use", async () => {
    screenIs(true);
    render(<HelpPanel help={HELP} onInsert={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Help" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Read the task again.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Je t'écris pour te proposer I am writing to suggest" })).toBeVisible();
    const group = screen.getByRole("button", { name: "Explain" });
    expect(group).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("button", { name: /Je suis désolé/ })).toBeNull();
    await userEvent.click(group);
    expect(screen.getByRole("button", { name: /Je suis désolé/ })).toBeVisible();
  });

  it("is closed at first on a phone, and opens on a tap", async () => {
    screenIs(false);
    render(<HelpPanel help={HELP} onInsert={vi.fn()} />);
    const toggle = screen.getByRole("button", { name: "Help" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.getByText("Read the task again.")).not.toBeVisible();
    await userEvent.click(toggle);
    expect(screen.getByText("Read the task again.")).toBeVisible();
  });

  it("puts in the French only, each marked in its language", async () => {
    const onInsert = vi.fn(() => true);
    render(<HelpPanel help={HELP} onInsert={onInsert} />);
    const button = screen.getByRole("button", { name: /Je t'écris/ });
    expect(within(button).getByText("Je t'écris pour te proposer")).toHaveAttribute("lang", "fr");
    expect(within(button).getByText("I am writing to suggest")).toHaveAttribute("lang", "en");
    await userEvent.click(button);
    expect(onInsert).toHaveBeenCalledWith("Je t'écris pour te proposer");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("says so when the text has no room left", async () => {
    render(<HelpPanel help={HELP} onInsert={() => false} />);
    await userEvent.click(screen.getByRole("button", { name: /Je t'écris/ }));
    expect(screen.getByRole("status")).toHaveTextContent("Your text is too long to add this phrase.");
  });

  it("says so for a phrase of its children too", async () => {
    render(
      <HelpPanel help={HELP} onInsert={() => false}>
        {(insert) => <button onClick={() => insert("Phrase")}>Suggestion</button>}
      </HelpPanel>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Suggestion" }));
    expect(screen.getByRole("status")).toHaveTextContent("Your text is too long to add this phrase.");
  });

  it("speaks French to a learner who chose it", async () => {
    await i18n.changeLanguage("fr");
    render(<HelpPanel help={HELP} onInsert={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Aide" })).toBeInTheDocument();
    expect(screen.getByText("Relis la consigne.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Expliquer" })).toBeInTheDocument();
  });
});
