import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import { shellRoute } from "../../test/routeTable";

const h = vi.hoisted(() => ({
  getGrammarTopic: vi.fn(),
  startGrammarSession: vi.fn(),
  navigate: vi.fn(),
  user: { target_language: "fr" },
}));
vi.mock("../../api/grammar", () => ({
  getGrammarTopic: h.getGrammarTopic,
  startGrammarSession: h.startGrammarSession,
}));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("react-router-dom", async (orig) => ({ ...(await orig()), useNavigate: () => h.navigate }));

import GrammarTopic from "../GrammarTopic";

const TOPIC = {
  id: 9,
  slug: "passe-compose",
  title: "Le passe compose",
  summary: "TOPIC-SUMMARY",
  category_name: "Verbs",
  cefr_level: "A2",
  status: "learning",
  mastery: 40,
  drill_count: 6,
  explanation: "Use it for finished actions.\n\n| Aux | Form |\n| --- | --- |\n| avoir | j'ai mange |",
  formula: "avoir + participe",
  examples: [{ fr: "J'ai mange une pomme.", en: "I ate an apple." }],
  exceptions: ["Verbs of motion take etre."],
  common_mistakes: [{ wrong: "Je suis mange", right: "J'ai mange", note: "Manger takes avoir." }],
};

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/grammar/topics/passe-compose"]}>
      <Routes>
        <Route path="/grammar/topics/:slug" element={<GrammarTopic />} />
      </Routes>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  h.user = { target_language: "fr" };
  h.getGrammarTopic.mockResolvedValue({ data: structuredClone(TOPIC) });
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("GrammarTopic", () => {
  it("shows the title, summary, level, category and mastery as notes, with a back link to the library", async () => {
    renderPage();
    expect(await screen.findByRole("heading", { level: 1, name: "Le passe compose" })).toBeInTheDocument();
    expect(screen.getByText("TOPIC-SUMMARY")).toBeInTheDocument();
    expect(screen.getByText("A2")).toBeInTheDocument();
    expect(screen.getByText("Verbs")).toHaveAttribute("lang", "fr");
    expect(screen.getByText("In progress 40%")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "All grammar topics" })).toHaveAttribute("href", "/grammar/library");
  });

  it("says Mastered and Not started", async () => {
    h.getGrammarTopic.mockResolvedValue({ data: { ...TOPIC, status: "mastered", mastery: 95 } });
    const { unmount } = renderPage();
    expect(await screen.findByText("Mastered")).toBeInTheDocument();
    unmount();
    h.getGrammarTopic.mockResolvedValue({ data: { ...TOPIC, status: "not_started", mastery: 0 } });
    renderPage();
    expect(await screen.findByText("Not started")).toBeInTheDocument();
  });

  it("renders the explanation as markdown, tables included, and the formula", async () => {
    renderPage();
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(screen.getByText("avoir + participe")).toBeInTheDocument();
  });

  it("shows examples French first then English, and swaps for a learner of English", async () => {
    const { unmount } = renderPage();
    const fr = await screen.findByText("J'ai mange une pomme.");
    expect(fr).toHaveAttribute("lang", "fr");
    expect(fr.nextElementSibling).toHaveTextContent("I ate an apple.");
    unmount();
    h.user = { target_language: "en" };
    renderPage();
    const en = await screen.findByText("I ate an apple.");
    expect(en).toHaveAttribute("lang", "en");
    expect(en.nextElementSibling).toHaveTextContent("J'ai mange une pomme.");
  });

  it("lists the exceptions", async () => {
    renderPage();
    const list = (await screen.findByText("Verbs of motion take etre.")).closest("ul");
    expect(within(list).getAllByRole("listitem")).toHaveLength(1);
  });

  it("shows each common mistake struck through in err, the right form in ok, and a note, with text for screen readers", async () => {
    renderPage();
    const wrong = await screen.findByText("Je suis mange", { selector: ".text-err" });
    expect(wrong).toHaveClass("line-through", "text-err");
    expect(wrong).toHaveAttribute("lang", "fr");
    expect(screen.getByText("J'ai mange", { selector: ".text-ok" })).toBeInTheDocument();
    expect(screen.getByText("Manger takes avoir.")).toBeInTheDocument();
    const spoken = document.querySelector("li .sr-only");
    expect(spoken).toHaveTextContent("Wrong: Je suis mange. Right: J'ai mange.");
    expect([...spoken.querySelectorAll('[lang="fr"]')].map((el) => el.textContent)).toEqual(["Je suis mange", "J'ai mange"]);
  });

  it("marks what the topic says with the language being learned", async () => {
    renderPage();
    const said = ["TOPIC-SUMMARY", "Use it for finished actions.", "avoir + participe", "Verbs of motion take etre.", "Manger takes avoir."];
    for (const text of said) {
      const el = await screen.findByText(text);
      expect(el.closest("[lang]"), text).toHaveAttribute("lang", "fr");
    }
  });

  it("starts a drill with the same call and route as before", async () => {
    h.startGrammarSession.mockResolvedValue({ data: { session_id: 5, questions: [] } });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Start a drill" }));
    expect(h.startGrammarSession).toHaveBeenCalledWith({ topicId: 9, mode: "drill" });
    expect(sessionStorage.getItem("grammar_session_5")).toContain('"session_id":5');
    expect(h.navigate).toHaveBeenCalledWith("/grammar/drill/5");
  });

  it("opens no drill when the learner left before it started", async () => {
    let started;
    h.startGrammarSession.mockReturnValue(new Promise((resolve) => (started = resolve)));
    const { unmount } = renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Start a drill" }));
    unmount();

    started({ data: { session_id: 7, questions: [] } });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(h.navigate).not.toHaveBeenCalled();
  });

  it("says so when a drill cannot start, and keeps the topic", async () => {
    h.startGrammarSession.mockRejectedValue(new Error("x"));
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Start a drill" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not start the drill.");
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  });

  it("says how many questions the drill has, at most the ten a drill serves", async () => {
    const { unmount } = renderPage();
    expect(await screen.findByText("6 questions, a few minutes. Earns XP and mastery.")).toBeInTheDocument();
    unmount();
    h.getGrammarTopic.mockResolvedValue({ data: { ...TOPIC, drill_count: 17 } });
    renderPage();
    expect(await screen.findByText("10 questions, a few minutes. Earns XP and mastery.")).toBeInTheDocument();
  });

  it("says one question in the singular, in English and in French", async () => {
    h.getGrammarTopic.mockResolvedValue({ data: { ...TOPIC, drill_count: 1 } });
    const { unmount } = renderPage();
    expect(await screen.findByText("1 question. Earns XP and mastery.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start a drill" })).toBeInTheDocument();
    unmount();
    await i18n.changeLanguage("fr");
    renderPage();
    expect(await screen.findByText("1 question. Rapporte de l’XP et de la maîtrise.")).toBeInTheDocument();
  });

  it("offers no drill when the topic has none, with a calm line instead", async () => {
    h.getGrammarTopic.mockResolvedValue({ data: { ...TOPIC, drill_count: 0 } });
    renderPage();
    await screen.findByRole("heading", { level: 1 });
    expect(screen.queryByRole("button", { name: "Start a drill" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Earns XP and mastery/)).not.toBeInTheDocument();
    expect(screen.getByText(en.grammar.topic.noDrills)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(h.startGrammarSession).not.toHaveBeenCalled();
  });

  it("says it in French with tu when the topic has no drill", async () => {
    await i18n.changeLanguage("fr");
    h.getGrammarTopic.mockResolvedValue({ data: { ...TOPIC, drill_count: 0 } });
    renderPage();
    expect(await screen.findByText(/Pas encore d’exercice pour ce sujet/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Commencer un exercice" })).not.toBeInTheDocument();
  });

  it("has no emoji", async () => {
    const { container } = renderPage();
    await screen.findByRole("heading", { level: 1 });
    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it("shows a message and Retry when the request fails", async () => {
    h.getGrammarTopic.mockRejectedValueOnce(new Error("x"));
    renderPage();
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not load this topic.");
    await userEvent.click(screen.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument());
    expect(h.getGrammarTopic).toHaveBeenCalledTimes(2);
  });

  it("shows the topic's video between the summary and the explanation", async () => {
    const video = {
      url: "/media/lesson_videos/a.mp4",
      cover_url: "/media/lesson_videos/a.jpg",
      seconds: 55,
      width: 1920,
      height: 1080,
      transcript: ["Il pleuvait."],
    };
    h.getGrammarTopic.mockResolvedValue({ data: { ...TOPIC, video } });
    renderPage();
    const play = await screen.findByRole("button", { name: "Play the video: Le passe compose, 0:55" });
    const follows = (a, b) => a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING;
    expect(follows(screen.getByText("TOPIC-SUMMARY"), play)).toBeTruthy();
    expect(follows(play, screen.getByRole("heading", { name: "Explanation" }))).toBeTruthy();
  });

  it("has nothing about a video on a topic without one", async () => {
    h.getGrammarTopic.mockResolvedValue({ data: { ...TOPIC, video: null } });
    const { container } = renderPage();
    await screen.findByRole("heading", { level: 1 });
    expect(container.querySelector("video")).toBeNull();
    expect(screen.queryByRole("button", { name: en.grammar.topic.video.transcript })).not.toBeInTheDocument();
  });

  it("is a reading page on the sky", () => {
    expect(shellRoute("grammar/topics/:slug")).toEqual({
      element: "<Surface sky><GrammarTopic /></Surface>",
      inGroup: false,
    });
  });

  it("sits on one reading sheet, the back link first", async () => {
    renderPage();
    const title = await screen.findByRole("heading", { level: 1, name: "Le passe compose" });
    const sheet = document.querySelector("[data-reading-sheet]");
    expect(sheet).toContainElement(title);
    const back = screen.getByRole("link", { name: "All grammar topics" });
    expect(sheet).toContainElement(back);
    expect(back.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("loading is one quiet status line, with the back link", () => {
    h.getGrammarTopic.mockReturnValue(new Promise(() => {}));
    renderPage();
    expect(screen.getByRole("status")).toHaveTextContent(en.grammar.topic.loading);
    expect(screen.getByRole("link", { name: "All grammar topics" })).toHaveAttribute("href", "/grammar/library");
  });

  it("after a Retry that works, focus is on the title", async () => {
    h.getGrammarTopic.mockRejectedValueOnce(new Error("x"));
    renderPage();
    expect(screen.getByRole("link", { name: "All grammar topics" })).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: "Retry" }));
    const title = await screen.findByRole("heading", { level: 1 });
    await waitFor(() => expect(title).toHaveFocus());
  });
});
