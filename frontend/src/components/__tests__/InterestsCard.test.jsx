import { describe, it, expect, vi, beforeEach } from "vitest";
import userEvent from "@testing-library/user-event";
import { render, screen, waitFor } from "@testing-library/react";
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
    expect(screen.getByText("What do you like to read about? Pick a few.")).toBeInTheDocument();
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
    expect(screen.getByText("Qu'aimes-tu lire ? Choisis quelques thèmes.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Économie" })).toHaveAttribute("lang", "fr");
    expect(screen.getByRole("button", { name: "Passer" })).toBeInTheDocument();
  });
});
