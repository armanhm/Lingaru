import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import en from "../../../locales/en.json";

vi.mock("../../../api/examPrep", () => ({ unblockTraining: vi.fn() }));
import { unblockTraining } from "../../../api/examPrep";
import { StuckHelp } from "../StuckHelp";

const onInsert = vi.fn();
const renderIt = () => render(<StuckHelp exerciseId={301} getText={() => "Salut Lina"} onInsert={onInsert} />);
const button = () => screen.getByRole("button", { name: "I'm stuck" });

beforeEach(() => vi.resetAllMocks());

describe("StuckHelp", () => {
  it("sends the task and the text, and shows two ideas to read", async () => {
    unblockTraining.mockResolvedValue({ data: { ideas: ["Dis l'heure.", "Propose un lieu."], sentence: null } });
    renderIt();
    await userEvent.click(button());
    expect(unblockTraining).toHaveBeenCalledWith(301, "Salut Lina");
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual(["Dis l'heure.", "Propose un lieu."]);
    expect(screen.getByRole("list")).toHaveAttribute("lang", "fr");
    expect(screen.getByRole("status")).toContainElement(screen.getByRole("list"));
    // Ideas are for the learner to write: nothing to tap in.
    expect(screen.getAllByRole("button")).toEqual([button()]);
  });

  it("puts in a sentence on a tap", async () => {
    unblockTraining.mockResolvedValue({ data: { ideas: [], sentence: "On se retrouve à midi." } });
    renderIt();
    await userEvent.click(button());
    await userEvent.click(screen.getByRole("button", { name: "On se retrouve à midi." }));
    expect(onInsert).toHaveBeenCalledWith("On se retrouve à midi.");
  });

  it("asks once at a time and keeps focus on the button", async () => {
    let answer;
    unblockTraining.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    renderIt();
    await userEvent.click(button());
    await userEvent.keyboard("{Enter}");
    expect(unblockTraining).toHaveBeenCalledTimes(1);
    expect(button()).toHaveFocus();
    expect(screen.getByRole("status")).toHaveTextContent(en.examTraining.stuck.busy);
    answer({ data: { ideas: ["Un."], sentence: null } });
    expect(await screen.findByText("Un.")).toBeInTheDocument();
  });

  it.each([
    [{ response: { status: 503 } }, "failed"],
    [new Error("network"), "failed"],
    [{ response: { status: 429 } }, "limit"],
  ])("a failure is one calm line, and it can be asked again", async (error, line) => {
    unblockTraining.mockRejectedValueOnce(error);
    renderIt();
    await userEvent.click(button());
    expect(screen.getByRole("status")).toHaveTextContent(en.examTraining.stuck[line]);
    expect(screen.queryByRole("alert")).toBeNull();
    unblockTraining.mockResolvedValue({ data: { ideas: ["Un."], sentence: null } });
    await userEvent.click(button());
    expect(await screen.findByText("Un.")).toBeInTheDocument();
  });
});
