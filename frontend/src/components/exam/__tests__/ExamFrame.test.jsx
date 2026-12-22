import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import { ExamFrame } from "../ExamFrame";

function setup(props = {}) {
  const onQuit = vi.fn();
  const view = render(
    <ExamFrame
      section="CE"
      counter={{ current: 3, total: 15 }}
      secondsLeft={600}
      onQuit={onQuit}
      footer={<button>Valider</button>}
      {...props}
    >
      <p>Le contenu</p>
    </ExamFrame>,
  );
  return { onQuit, ...view };
}

describe("ExamFrame", () => {
  beforeEach(() => i18n.changeLanguage("fr"));
  afterEach(() => i18n.changeLanguage("en"));

  it("shows the top bar in French with the section's full name", () => {
    setup();
    expect(screen.getByText("TCF, Compréhension écrite")).toBeInTheDocument();
    expect(screen.getByText("Entraînement en conditions d'examen")).toBeInTheDocument();
    expect(screen.getByText("Question 3 sur 15")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "20");
    expect(screen.getByRole("timer")).toHaveTextContent("10:00");
  });

  it("shows the footer, the no-going-back note and the content in a named region, not a second main", () => {
    setup();
    expect(screen.getByRole("button", { name: "Valider" })).toBeInTheDocument();
    expect(screen.getByText("Pas de retour en arrière, comme à l'examen")).toBeInTheDocument();
    const region = screen.getByRole("region", { name: "TCF, Compréhension écrite" });
    expect(within(region).getByText("Le contenu")).toBeInTheDocument();
    expect(screen.queryByRole("main")).toBeNull();
  });

  it("is a plain full-viewport layer, not the sky", () => {
    const { container } = setup();
    const root = container.firstChild;
    expect(root.className).toContain("bg-exam-frame");
    expect(root.className).toContain("fixed");
    expect(root.className).toContain("inset-0");
    expect(root.className).not.toMatch(/sky|glass/);
  });

  it("confirms before ending: Continuer closes, Terminer quits once", async () => {
    const { onQuit } = setup();
    await userEvent.click(screen.getByRole("button", { name: "Quitter l'épreuve" }));
    const dialog = screen.getByRole("dialog", { name: "Terminer maintenant ?" });
    expect(dialog).toHaveTextContent("Tes réponses données comptent.");
    expect(dialog.className).toContain("bg-exam-pane");
    expect(dialog.className).not.toMatch(/glass|sky/);
    await userEvent.click(within(dialog).getByRole("button", { name: "Continuer" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onQuit).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "Quitter l'épreuve" }));
    await userEvent.click(screen.getByRole("button", { name: "Terminer" }));
    expect(onQuit).toHaveBeenCalledTimes(1);
  });

  it("lets the page open and close the confirmation itself", async () => {
    const onConfirmOpenChange = vi.fn();
    const { onQuit } = setup({ confirmOpen: true, onConfirmOpenChange });
    const dialog = screen.getByRole("dialog", { name: "Terminer maintenant ?" });
    await userEvent.click(within(dialog).getByRole("button", { name: "Continuer" }));
    expect(onConfirmOpenChange).toHaveBeenCalledWith(false);
    // Controlled: it stays until the page closes it.
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(onQuit).not.toHaveBeenCalled();
  });

  it("gives focus back to the quit button after Continuer and after Escape", async () => {
    setup();
    const quit = screen.getByRole("button", { name: "Quitter l'épreuve" });
    await userEvent.click(quit);
    await userEvent.click(screen.getByRole("button", { name: "Continuer" }));
    expect(quit).toHaveFocus();
    await userEvent.click(quit);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(quit).toHaveFocus();
  });

  it("has no pause button unless the page can pause", () => {
    setup();
    expect(screen.queryByRole("button", { name: "Mettre l'épreuve en pause" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reprendre" })).toBeNull();
  });

  it("offers Pause while running", async () => {
    const onPause = vi.fn();
    const onUnpause = vi.fn();
    setup({ onPause, onUnpause });
    // Named for the test (a recording has its own Pause), showing the word Pause.
    const button = screen.getByRole("button", { name: "Mettre l'épreuve en pause" });
    expect(button).toHaveTextContent(/^Pause$/);
    expect(button).not.toHaveAttribute("aria-pressed");
    await userEvent.click(button);
    expect(onPause).toHaveBeenCalledTimes(1);
    expect(onUnpause).not.toHaveBeenCalled();
  });

  it("offers Reprendre while paused and says so on the timer", async () => {
    const onPause = vi.fn();
    const onUnpause = vi.fn();
    setup({ onPause, onUnpause, paused: true });
    expect(screen.getByText("En pause")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mettre l'épreuve en pause" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Reprendre" }));
    expect(onUnpause).toHaveBeenCalledTimes(1);
    expect(onPause).not.toHaveBeenCalled();
  });

  it("disables the button while a pause request is out", () => {
    setup({ onPause: vi.fn(), pauseBusy: true });
    expect(screen.getByRole("button", { name: "Mettre l'épreuve en pause" })).toBeDisabled();
  });

  it("passes the clock mode to the timer", () => {
    setup({ clockMode: "elapsed" });
    expect(screen.getByText("Temps passé")).toBeInTheDocument();
  });
  it("puts the page's steps in place of the counter, and its own note or none", () => {
    setup({
      counter: undefined,
      steps: <nav aria-label="Les tâches">Tâche 1</nav>,
      note: null,
    });
    expect(screen.getByRole("navigation", { name: "Les tâches" })).toBeInTheDocument();
    expect(screen.queryByText(/Question/)).toBeNull();
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.queryByText("Pas de retour en arrière, comme à l'examen")).toBeNull();
  });

  it("shows the page's own confirmation text when given", async () => {
    setup({ confirmBody: <p>Il te reste 10:00.</p> });
    await userEvent.click(screen.getByRole("button", { name: "Quitter l'épreuve" }));
    const dialog = screen.getByRole("dialog", { name: "Terminer maintenant ?" });
    expect(dialog).toHaveTextContent("Il te reste 10:00.");
    expect(dialog).not.toHaveTextContent("Tes réponses données comptent.");
    expect(dialog).toHaveAccessibleDescription("Il te reste 10:00.");
  });

  it("shows the page's own confirmation buttons when given", async () => {
    setup({ confirmOpen: true, onConfirmOpenChange: vi.fn(), confirmActions: <button type="button">Réessayer</button> });
    const dialog = screen.getByRole("dialog", { name: "Terminer maintenant ?" });
    expect(within(dialog).getByRole("button", { name: "Réessayer" })).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", { name: "Continuer" })).toBeNull();
    expect(within(dialog).queryByRole("button", { name: "Terminer" })).toBeNull();
  });

  it("widens the content for two panes", () => {
    setup({ wide: true });
    const region = screen.getByRole("region", { name: "TCF, Compréhension écrite" });
    expect(region.firstChild.className).toContain("max-w-6xl");
  });
});
