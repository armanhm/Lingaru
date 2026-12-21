import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import i18n from "../../i18n";
import MistakeJournal from "../MistakeJournal";
import { getMistakes, markMistakesReviewed } from "../../api/progress";
import { shellRoute } from "../../test/routeTable";

const h = vi.hoisted(() => ({ user: { target_language: "fr" } }));

vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("../../api/progress", () => ({ getMistakes: vi.fn(), markMistakesReviewed: vi.fn() }));
vi.mock("../../components/core/MistakesByPoint", () => ({
  default: () => <div data-testid="by-point" />,
}));

const GENDER = {
  id: 1,
  question_prompt: "Le ___ chat",
  user_answer: "la",
  correct_answer: "le",
  mistake_type: "gender",
  reviewed: false,
};

const page = (results) => ({ data: { count: results.length, results } });

beforeEach(async () => {
  h.user = { target_language: "fr" };
  getMistakes.mockReset();
  getMistakes.mockResolvedValue({ data: { results: [] } });
  markMistakesReviewed.mockReset();
  markMistakesReviewed.mockResolvedValue({ data: {} });
  await i18n.changeLanguage("en");
});

describe("MistakeJournal", () => {
  it("shows the by-point panel to a learner of French", async () => {
    h.user = { target_language: "fr" };
    render(<MistakeJournal />);
    expect(screen.getByTestId("by-point")).toBeInTheDocument();
    await waitFor(() => expect(getMistakes).toHaveBeenCalled());
  });

  it("hides the by-point panel from a learner of English", async () => {
    h.user = { target_language: "en" };
    render(<MistakeJournal />);
    expect(screen.queryByTestId("by-point")).not.toBeInTheDocument();
    await waitFor(() => expect(getMistakes).toHaveBeenCalled());
  });

  it("declares the sky at its route", () =>
    expect(shellRoute("progress/mistakes")).toEqual({
      element: "<Surface sky><MistakeJournal /></Surface>",
      inGroup: false,
    }));

  it("lists a mistake struck through with the right answer beside it", async () => {
    getMistakes.mockResolvedValue(page([GENDER]));
    const { container } = render(<MistakeJournal />);
    expect(await screen.findByText("Le ___ chat")).toBeInTheDocument();
    expect(container.querySelector("del")).toHaveTextContent("la");
    expect(container.querySelector("ins")).toHaveTextContent("le");
    expect(within(screen.getByRole("list", { name: "Mistakes" })).getByText("Gender")).toBeInTheDocument();
  });

  it("shows a chat correction: no question, type Other", async () => {
    getMistakes.mockResolvedValue(
      page([
        { id: 7, question_prompt: "", user_answer: "je suis allé", correct_answer: "je suis allée", mistake_type: "other", reviewed: false },
        { id: 8, question_prompt: "", user_answer: "Bonjour,Zélie", correct_answer: "Bonjour, Zélie", mistake_type: "punctuation", reviewed: false },
      ]),
    );
    render(<MistakeJournal />);
    const list = await screen.findByRole("list", { name: "Mistakes" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    // No question line: the row's text starts with the correction itself.
    for (const item of items) expect(item).toHaveTextContent(/^You wrote/);
    expect(within(items[0]).getByText("Other")).toBeInTheDocument();
    expect(within(items[1]).getByText("Other")).toBeInTheDocument();
    expect(within(list).queryByText("punctuation")).not.toBeInTheDocument();
  });

  it("shows a game's mistake with its game and what was asked", async () => {
    getMistakes.mockResolvedValue(
      page([
        { id: 9, question_prompt: "le pont", user_answer: "street", correct_answer: "bridge", mistake_type: "meaning", source: "speed_round", reviewed: false },
        { id: 10, question_prompt: "station", user_answer: "gera", correct_answer: "gare", mistake_type: "spelling", source: "word_scramble", reviewed: false },
        { id: 11, question_prompt: "", user_answer: "je suis allé", correct_answer: "je suis allée", mistake_type: "other", source: "chat", reviewed: false },
      ]),
    );
    render(<MistakeJournal />);
    const list = await screen.findByRole("list", { name: "Mistakes" });
    const [speed, scramble, chat] = within(list).getAllByRole("listitem");
    expect(within(speed).getByText("le pont")).toBeInTheDocument();
    expect(within(speed).getByText("Meaning")).toBeInTheDocument();
    expect(within(speed).getByText("From Speed Round")).toBeInTheDocument();
    expect(within(scramble).getByText("From Word Scramble")).toBeInTheDocument();
    expect(within(chat).getByText("Other")).toBeInTheDocument();
    expect(within(scramble).getByText("Spelling")).toBeInTheDocument();
    // Only a game is named: a chat correction keeps its plain chips.
    expect(within(chat).queryByText(/^From /)).not.toBeInTheDocument();
  });

  it("names the listening game by the hub's own name, in both languages", async () => {
    const row = { id: 13, question_prompt: "station", user_answer: "garre", correct_answer: "gare", mistake_type: "spelling", source: "listening_challenge", reviewed: false };
    getMistakes.mockResolvedValue(page([row]));
    const { unmount } = render(<MistakeJournal />);
    expect(await screen.findByText("From Listening Challenge")).toBeInTheDocument();
    unmount();
    await i18n.changeLanguage("fr");
    render(<MistakeJournal />);
    expect(await screen.findByText("Jeu : Défi d'écoute")).toBeInTheDocument();
  });

  it("a game answer with nothing given says so, not struck through", async () => {
    getMistakes.mockResolvedValue(
      page([{ id: 12, question_prompt: "le pont", user_answer: "", correct_answer: "bridge", mistake_type: "meaning", source: "speed_round", reviewed: false }]),
    );
    const { container } = render(<MistakeJournal />);
    const none = await screen.findByText("No answer");
    expect(none.closest("del")).toBeNull();
    expect(container.querySelector("del")).toBeNull();
    expect(container.querySelector("ins")).toHaveTextContent("bridge");
    expect(screen.getByRole("checkbox", { name: "Select: No answer to bridge" })).toBeInTheDocument();
  });

  it("Meaning is a type to filter by", async () => {
    render(<MistakeJournal />);
    await screen.findByText("No mistakes found.");
    fireEvent.click(screen.getByRole("button", { name: "Meaning" }));
    await waitFor(() => expect(getMistakes).toHaveBeenLastCalledWith({ type: "meaning" }));
  });

  it("a type chip asks again for that type", async () => {
    getMistakes.mockResolvedValue(page([GENDER]));
    render(<MistakeJournal />);
    await screen.findByText("Le ___ chat");
    const chip = screen.getByRole("button", { name: "Conjugation" });
    fireEvent.click(chip);
    await waitFor(() => expect(getMistakes).toHaveBeenLastCalledWith({ type: "conjugation" }));
    expect(chip).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "All types" })).toHaveAttribute("aria-pressed", "false");
  });

  it("a reviewed chip asks for the open ones", async () => {
    getMistakes.mockResolvedValue(page([GENDER]));
    render(<MistakeJournal />);
    await screen.findByText("Le ___ chat");
    expect(getMistakes).toHaveBeenLastCalledWith({});
    fireEvent.click(screen.getByRole("button", { name: "Not reviewed" }));
    await waitFor(() => expect(getMistakes).toHaveBeenLastCalledWith({ reviewed: "false" }));
    expect(screen.getByRole("button", { name: "Not reviewed" })).toHaveAttribute("aria-pressed", "true");
  });

  it("marks the chosen mistakes as reviewed, then reloads", async () => {
    getMistakes.mockResolvedValue(page([GENDER]));
    render(<MistakeJournal />);
    await screen.findByText("Le ___ chat");
    expect(screen.queryByRole("button", { name: /^Mark/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select: la to le" }));
    fireEvent.click(screen.getByRole("button", { name: "Mark 1 as reviewed" }));
    await waitFor(() => expect(getMistakes).toHaveBeenCalledTimes(2));
    expect(markMistakesReviewed).toHaveBeenCalledWith([1]);
    await screen.findByText("Le ___ chat");
    expect(screen.queryByRole("button", { name: /^Mark/ })).not.toBeInTheDocument();
  });

  it("a failed mark: one alert line in the row, the choice kept", async () => {
    getMistakes.mockResolvedValue(page([GENDER]));
    markMistakesReviewed.mockRejectedValue(new Error("net"));
    render(<MistakeJournal />);
    await screen.findByText("Le ___ chat");
    fireEvent.click(screen.getByRole("checkbox", { name: "Select: la to le" }));
    fireEvent.click(screen.getByRole("button", { name: "Mark 1 as reviewed" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not mark them as reviewed.");
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByRole("checkbox", { name: "Select: la to le" })).toBeChecked();
    expect(getMistakes).toHaveBeenCalledTimes(1);
  });

  it("a failed load: the alert and Retry, which asks again", async () => {
    getMistakes.mockRejectedValueOnce(new Error("net"));
    render(<MistakeJournal />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Your mistakes could not load.");
    getMistakes.mockResolvedValue(page([GENDER]));
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("Le ___ chat")).toBeInTheDocument();
    expect(getMistakes).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("empty: one plain line; with filters, the filtered line", async () => {
    render(<MistakeJournal />);
    expect(await screen.findByText("No mistakes found.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Mistakes" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Spelling" }));
    expect(await screen.findByText("No mistakes match these filters.")).toBeInTheDocument();
    expect(screen.queryByText("No mistakes found.")).not.toBeInTheDocument();
  });

  it("speaks French", async () => {
    await i18n.changeLanguage("fr");
    render(<MistakeJournal />);
    expect(screen.getByRole("heading", { level: 1, name: "Journal des erreurs" })).toBeInTheDocument();
    expect(await screen.findByText("Aucune erreur trouvée.")).toBeInTheDocument();
  });
});
