import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { useLayoutEffect } from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";

/*
 * An agent's run on the Chat pattern. The agents API and the assistant API
 * are stand-ins: nothing here calls a real AI or speech service. The agent
 * and its sessions are made up.
 */

const agents = vi.hoisted(() => ({ getAgent: vi.fn(), startAgentRun: vi.fn(), getAgentRuns: vi.fn() }));
const assistant = vi.hoisted(() => ({ sendChatMessage: vi.fn(), getConversation: vi.fn() }));
vi.mock("../../api/agents", () => agents);
vi.mock("../../api/assistant", () => assistant);
vi.mock("../../components/AudioPlayButton", () => ({ default: () => null }));

import { shellRoute } from "../../test/routeTable";
import { dropAllUnsent } from "../../lib/unsentChat";
import AgentRun from "../AgentRun";

const STARTER = "Fais-moi réviser le passé composé.";
const AGENT = {
  slug: "tuteur",
  name: "Tuteur",
  tagline: "Révise les temps en parlant",
  description: "Un agent qui te fait conjuguer au fil d'une conversation.",
  mode: "conversation",
  tint: "from-accent-400 to-accent-600",
  capabilities: ["Corrige tes verbes"],
  best_for: ["B1"],
  suggested_questions: [STARTER, "Quand utiliser l'imparfait ?"],
};
const RUNS = [
  { id: 2, conversation_id: 12, title: "Au marché", started_at: "2026-12-16T18:30:00Z", message_count: 2 },
  { id: 1, conversation_id: 11, title: "Être ou avoir", started_at: "2026-12-12T09:15:00Z", message_count: 2 },
];
const THREADS = {
  12: [
    { id: 121, role: "user", content: "J'ai allé au marché." },
    { id: 122, role: "assistant", content: "On dit **je suis allé**." },
  ],
  11: [
    {
      id: 111,
      role: "user",
      content: "Je suis mangé une pomme.",
      correction_status: "done",
      corrections: [{ id: "c1", original: "Je suis mangé", corrected: "J'ai mangé", reason: "Manger prend avoir." }],
    },
    { id: 112, role: "assistant", content: "Presque : **j'ai mangé**." },
  ],
};

const DOWN = { response: { status: 503, data: { detail: "English" } } };

function renderPage(entry = "/agents/tuteur") {
  return render(
    <MemoryRouter initialEntries={[entry]}>
      <Routes>
        <Route path="/agents/:slug" element={<AgentRun />} />
        <Route path="/agents" element={<p>all agents</p>} />
        <Route path="/assistant" element={<p>assistant</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

const title = () => screen.findByRole("heading", { level: 1, name: "Tuteur" });
const log = () => screen.getByRole("log", { name: "Tuteur" });
const field = () => screen.getByRole("textbox", { name: en.agentRun.fieldLabel });

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
});

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  agents.getAgent.mockResolvedValue({ data: structuredClone(AGENT) });
  agents.startAgentRun.mockResolvedValue({ data: { conversation_id: 3 } });
  agents.getAgentRuns.mockResolvedValue({ data: structuredClone(RUNS) });
  assistant.sendChatMessage.mockResolvedValue({
    data: { reply: "Allons-y : **je suis allé**.", conversation_id: 3, provider: "fake" },
  });
  assistant.getConversation.mockImplementation(async (id) => ({ data: { id, messages: structuredClone(THREADS[id]) } }));
});

afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("AgentRun on the Chat pattern", () => {
  // The old agent's reply answers after the new address is on screen but before
  // React's passive effects run. No act() for that step: it would run them at once.
  it("a reply landing as the agent changes is not added to the new thread", async () => {
    const user = userEvent.setup();
    let reply;
    assistant.sendChatMessage.mockImplementationOnce(() => new Promise((resolve) => (reply = resolve)));
    function Other() {
      const { pathname } = useLocation();
      useLayoutEffect(() => {
        if (pathname === "/agents/autre") reply({ data: { reply: "Réponse en retard", conversation_id: 3 } });
      }, [pathname]);
      return <Link to="/agents/autre">other agent</Link>;
    }
    render(
      <MemoryRouter initialEntries={["/agents/tuteur"]}>
        <Routes>
          <Route path="/agents/:slug" element={<AgentRun />} />
        </Routes>
        <Other />
      </MemoryRouter>,
    );
    await title();
    await user.click(screen.getByRole("button", { name: STARTER }));
    agents.getAgent.mockResolvedValue({ data: { ...structuredClone(AGENT), slug: "autre", name: "Autre" } });
    const wasActing = globalThis.IS_REACT_ACT_ENVIRONMENT;
    globalThis.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      screen.getByText("other agent").click();
      await new Promise((resolve) => setTimeout(resolve, 50));
    } finally {
      globalThis.IS_REACT_ACT_ENVIRONMENT = wasActing;
    }
    expect(await screen.findByRole("heading", { level: 1, name: "Autre" })).toBeInTheDocument();
    expect(screen.queryByText("Réponse en retard")).toBeNull();
  });

  it("another agent's address starts clean: its own name, no old messages", async () => {
    const user = userEvent.setup();
    function Other() {
      return <Link to="/agents/autre">other agent</Link>;
    }
    render(
      <MemoryRouter initialEntries={["/agents/tuteur"]}>
        <Other />
        <Routes>
          <Route path="/agents/:slug" element={<AgentRun />} />
        </Routes>
      </MemoryRouter>,
    );
    await title();
    await user.click(screen.getByRole("button", { name: STARTER }));
    await within(log()).findByText(STARTER);
    agents.getAgent.mockResolvedValue({ data: { ...structuredClone(AGENT), slug: "autre", name: "Autre" } });
    await user.click(screen.getByRole("link", { name: "other agent" }));
    expect(await screen.findByRole("heading", { level: 1, name: "Autre" })).toBeInTheDocument();
    expect(screen.queryByText("Allons-y :", { exact: false })).toBeNull();
    expect(within(screen.getByRole("log", { name: "Autre" })).queryByText(STARTER, { selector: "p" })).toBeNull();
    expect(agents.startAgentRun).toHaveBeenLastCalledWith("autre");
  });

  it("fills the sky as a chat", () => {
    expect(shellRoute("agents/:slug")).toEqual({ element: "<Surface sky fill><AgentRun /></Surface>", inGroup: false });
  });

  it("shows the agent and its starters, and a starter sends at once", async () => {
    const user = userEvent.setup();
    renderPage();
    const h1 = await title();
    expect(h1).toHaveClass("text-fg");
    expect(screen.getAllByText("@tuteur")[0]).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.agentRun.back })).toHaveAttribute("href", "/agents");
    // The intro: tagline, description, what it does and what it is for.
    expect(within(log()).getByText(AGENT.tagline)).toBeInTheDocument();
    expect(within(log()).getByText(AGENT.description)).toBeInTheDocument();
    expect(within(log()).getByText(en.agentRun.capabilities)).toBeInTheDocument();
    expect(within(log()).getByText("Corrige tes verbes")).toBeInTheDocument();
    expect(within(log()).getByText(en.agentRun.bestFor)).toBeInTheDocument();
    expect(within(log()).getByText("B1")).toBeInTheDocument();
    // No tint bar.
    expect(log().innerHTML).not.toMatch(/from-accent-400|bg-linear/);
    // The first suggested question is the field's placeholder.
    expect(field()).toHaveAttribute("placeholder", STARTER);
    expect(within(log()).getByText(en.agentRun.start)).toBeInTheDocument();

    await user.click(within(log()).getByRole("button", { name: STARTER }));
    expect(assistant.sendChatMessage).toHaveBeenCalledWith(STARTER, "conversation", 3, "tuteur");
    const mine = (await within(log()).findAllByText(STARTER)).find((el) => el.closest("[data-bubble]"));
    expect(mine.closest("[data-bubble]")).toHaveAttribute("data-bubble", "me");
    const reply = await within(log()).findByText("je suis allé");
    expect(reply.tagName).toBe("STRONG");
    expect(reply.closest("[data-bubble]")).toHaveAttribute("data-bubble", "tutor");
    // Speakers: the learner and the agent, by name.
    expect(within(log()).getByText(en.agentRun.you)).toHaveClass("text-fg");
    expect(within(log()).getAllByText("Tuteur").length).toBeGreaterThan(0);
    // The starters go once there is a message.
    expect(within(log()).queryByText(en.agentRun.start)).toBeNull();
    expect(document.body.textContent).not.toContain(String.fromCodePoint(0x2014));
  });

  it("renders a reply's blocks under the tutor bubble, live and in a resumed session", async () => {
    const user = userEvent.setup();
    const blocks = [{ type: "vocab_card", french: "la boulangerie", english: "the bakery" }];
    assistant.sendChatMessage.mockResolvedValue({
      data: { reply: "Voici un mot.", conversation_id: 3, provider: "fake", blocks },
    });
    assistant.getConversation.mockImplementation(async (id) => ({
      data: {
        id,
        messages: [
          { id: 1, role: "user", content: "Un mot ?", blocks: [{ type: "vocab_card", french: "nope", english: "nope" }] },
          { id: 2, role: "assistant", content: "Voici un autre mot.", blocks: [{ type: "vocab_card", french: "le fromage", english: "the cheese" }] },
        ],
      },
    }));
    renderPage();
    await title();
    await user.click(within(log()).getByRole("button", { name: STARTER }));
    const word = await within(log()).findByText("la boulangerie");
    expect(within(log()).getByText("the bakery")).toBeInTheDocument();
    const bubble = within(log()).getByText("Voici un mot.").closest("[data-bubble]");
    expect(bubble).toHaveAttribute("data-bubble", "tutor");
    expect(bubble.parentElement).toContainElement(word);

    await user.click(screen.getByRole("button", { name: `${en.agentRun.sessions} 2` }));
    const drawer = screen.getByRole("dialog", { name: en.agentRun.sessionsTitle });
    await user.click(within(drawer).getAllByRole("button").find((b) => b.textContent.includes("Au marché")));
    expect(await within(log()).findByText("le fromage")).toBeInTheDocument();
    // Only the tutor's messages carry blocks.
    expect(within(log()).queryByText("nope")).toBeNull();
  });

  it("Enter sends and Shift+Enter keeps a new line", async () => {
    const user = userEvent.setup();
    renderPage();
    await title();
    await user.type(field(), "Bonjour{Shift>}{Enter}{/Shift}toi");
    expect(field()).toHaveValue("Bonjour\ntoi");
    expect(assistant.sendChatMessage).not.toHaveBeenCalled();
    await user.type(field(), "{Enter}");
    expect(assistant.sendChatMessage).toHaveBeenCalledWith("Bonjour\ntoi", "conversation", 3, "tuteur");
    expect(await within(log()).findByText("je suis allé")).toBeInTheDocument();
    expect(field()).toHaveValue("");
  });

  it("a failed send shows one error line in the thread", async () => {
    const user = userEvent.setup();
    assistant.sendChatMessage.mockRejectedValue(new Error("offline"));
    renderPage();
    await title();
    await user.type(field(), "Bonjour{Enter}");
    const alert = await within(log()).findByRole("alert");
    expect(alert).toHaveTextContent(en.agentRun.sendError);
    expect(within(log()).getAllByRole("alert")).toHaveLength(1);
    // Sending again is the retry: no Retry button.
    expect(within(log()).queryByRole("button", { name: en.common.retry })).toBeNull();
  });

  it("a failed send gives the words back and takes its bubble away", async () => {
    const user = userEvent.setup();
    assistant.sendChatMessage.mockRejectedValueOnce(DOWN);
    renderPage();
    await title();
    await user.type(field(), "Bonjour{Enter}");
    const { unavailable, textBack } = en.assistant.errors;
    expect((await within(log()).findByRole("alert")).textContent).toBe(`${unavailable} ${textBack}`);
    expect(field()).toHaveValue("Bonjour");
    expect(field()).toHaveFocus();
    expect(within(log()).queryByText("Bonjour")).toBeNull();

    await user.keyboard("{Enter}");
    expect(await within(log()).findByText("je suis allé")).toBeInTheDocument();
    expect(within(log()).getAllByText("Bonjour")).toHaveLength(1);
    expect(field()).toHaveValue("");
  });

  it("a starter whose send fails is in the field, which has the focus", async () => {
    const user = userEvent.setup();
    assistant.sendChatMessage.mockRejectedValueOnce(DOWN);
    renderPage();
    await title();
    await user.click(screen.getByRole("button", { name: STARTER }));
    await within(log()).findByRole("alert");
    expect(field()).toHaveValue(STARTER);
    expect(field()).toHaveFocus();
  });

  it("a send that fails once another session is open still gives the words back", async () => {
    const user = userEvent.setup();
    let fail;
    assistant.sendChatMessage.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    renderPage();
    await title();
    await user.type(field(), "Bonjour{Enter}");
    await user.click(screen.getByRole("button", { name: /^Au marché/ }));
    await within(log()).findByText("J'ai allé au marché.");
    await act(async () => fail(DOWN));
    expect(field()).toHaveValue("Bonjour");
    expect(within(log()).getByText("J'ai allé au marché.")).toBeInTheDocument();
  });

  it("words whose send failed after the learner left wait on this agent's page only", async () => {
    const user = userEvent.setup();
    localStorage.setItem("access_token", `h.${btoa(JSON.stringify({ user_id: 7 }))}.s`);
    let fail;
    assistant.sendChatMessage.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    const first = renderPage();
    await title();
    await user.type(field(), "Bonjour{Enter}");
    first.unmount();
    await act(async () => fail(DOWN));

    const other = renderPage("/agents/autre");
    await title();
    expect(field()).toHaveValue("");
    expect(screen.queryByText(en.assistant.restored)).toBeNull();
    other.unmount();

    // The line is there, empty, until the agent and its field are: only then is it read out.
    const detail = agents.getAgent.getMockImplementation();
    let load;
    agents.getAgent.mockReturnValueOnce(new Promise((resolve) => (load = resolve)));
    renderPage();
    await act(async () => {});
    const before = document.querySelector('p.sr-only[role="status"]');
    expect(before).toBeEmptyDOMElement();
    await act(async () => load(await detail("tuteur")));
    await title();
    await waitFor(() => expect(field()).toHaveValue("Bonjour"));
    const line = await screen.findByText(en.assistant.restored);
    expect(line).toHaveAttribute("role", "status");
    expect(line).toBe(before);
    expect(assistant.sendChatMessage).toHaveBeenCalledTimes(1);
  });

  it("someone else signed in while a send was running gets nothing of it", async () => {
    const user = userEvent.setup();
    const token = (id) => `h.${btoa(JSON.stringify({ user_id: id }))}.s`;
    localStorage.setItem("access_token", token(7));
    let fail;
    assistant.sendChatMessage.mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    renderPage();
    await title();
    await user.type(field(), "Mon quartier{Enter}");
    dropAllUnsent();
    localStorage.setItem("access_token", token(8));
    await act(async () => fail(DOWN));
    expect(field()).toHaveValue("");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(Object.keys(localStorage)).toEqual(["access_token"]);
  });

  it("the side list and the drawer list the runs; picking one resumes it", async () => {
    const user = userEvent.setup();
    renderPage();
    await title();
    const side = screen.getByRole("navigation", { name: en.agentRun.sessionsTitle });
    expect(side).toHaveClass("hidden", "lg:flex");
    expect(within(side).getAllByRole("button").map((b) => b.textContent)).toEqual([
      expect.stringMatching(/^Au marché .*2 messages$/),
      expect.stringMatching(/^Être ou avoir .*2 messages$/),
      en.agentRun.newSession,
    ]);

    await user.click(within(side).getByRole("button", { name: /^Au marché/ }));
    expect(assistant.getConversation).toHaveBeenLastCalledWith(12, { limit: 100 });
    expect(await within(log()).findByText("J'ai allé au marché.")).toBeInTheDocument();
    expect(within(side).getByRole("button", { name: /^Au marché/ })).toHaveAttribute("aria-current", "true");

    // The drawer: the same runs, each with its date and count, and the tip.
    const sessions = screen.getByRole("button", { name: `${en.agentRun.sessions} 2` });
    // On wide screens the side list has the sessions.
    expect(sessions).toHaveClass("min-h-11", "min-w-11", "lg:hidden");
    await user.click(sessions);
    const drawer = screen.getByRole("dialog", { name: en.agentRun.sessionsTitle });
    const items = within(drawer).getAllByRole("button").filter((b) => b.textContent.includes("messages"));
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent("Au marché");
    expect(items[0]).toHaveTextContent(/2 messages/);
    expect(items[0]).toHaveAttribute("aria-current", "true");
    expect(within(drawer).getByRole("link", { name: "Assistant" })).toHaveAttribute("href", "/assistant");
    expect(drawer).toHaveTextContent("Type @tuteur in the Assistant to call this agent during a conversation.");

    await user.click(items[1]);
    expect(assistant.getConversation).toHaveBeenLastCalledWith(11, { limit: 100 });
    expect(await within(log()).findByText("Je suis mangé une pomme.")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("the drawer says when there is no session yet", async () => {
    const user = userEvent.setup();
    agents.getAgentRuns.mockResolvedValue({ data: [] });
    renderPage();
    await title();
    await user.click(screen.getByRole("button", { name: en.agentRun.sessions }));
    const drawer = screen.getByRole("dialog", { name: en.agentRun.sessionsTitle });
    expect(within(drawer).getByText(en.agentRun.noSessions)).toBeInTheDocument();
  });

  it("New session starts a fresh run and empties the thread", async () => {
    const user = userEvent.setup();
    renderPage();
    await title();
    await user.type(field(), "Bonjour{Enter}");
    expect(await within(log()).findByText("je suis allé")).toBeInTheDocument();

    agents.startAgentRun.mockResolvedValue({ data: { conversation_id: 4 } });
    const fresh = screen.getAllByRole("button", { name: en.agentRun.newSession })[0];
    expect(fresh).toHaveClass("min-h-11", "min-w-11");
    await user.click(fresh);
    expect(agents.startAgentRun).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(within(log()).queryByText("je suis allé")).toBeNull());
    expect(within(log()).getByText(en.agentRun.start)).toBeInTheDocument();
    expect(agents.getAgentRuns).toHaveBeenCalledTimes(2);

    await user.click(within(log()).getByRole("button", { name: STARTER }));
    expect(assistant.sendChatMessage).toHaveBeenLastCalledWith(STARTER, "conversation", 4, "tuteur");
  });

  it("New session stays focused and does nothing while a message is on its way", async () => {
    const user = userEvent.setup();
    let answer;
    assistant.sendChatMessage.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    renderPage();
    await title();
    await user.type(field(), "Bonjour{Enter}");
    const fresh = screen.getAllByRole("button", { name: en.agentRun.newSession })[0];
    expect(fresh).toHaveAttribute("aria-disabled", "true");
    expect(fresh).not.toBeDisabled();
    fresh.focus();
    await user.click(fresh);
    expect(agents.startAgentRun).toHaveBeenCalledTimes(1);
    expect(fresh).toHaveFocus();
    answer({ data: { reply: "Salut !", conversation_id: 3 } });
    expect(await within(log()).findByText("Salut !")).toBeInTheDocument();
    expect(fresh).not.toHaveAttribute("aria-disabled");
  });

  it("a reply to a run the learner left is not added to the one they opened", async () => {
    const user = userEvent.setup();
    let answer;
    assistant.sendChatMessage.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
    renderPage();
    await title();
    await user.type(field(), "Bonjour{Enter}");
    const side = screen.getByRole("navigation", { name: en.agentRun.sessionsTitle });
    await user.click(within(side).getByRole("button", { name: /^Au marché/ }));
    expect(await within(log()).findByText("J'ai allé au marché.")).toBeInTheDocument();
    answer({ data: { reply: "Trop tard.", conversation_id: 3 } });
    await waitFor(() => expect(assistant.sendChatMessage).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    expect(within(log()).queryByText("Trop tard.")).toBeNull();
    expect(within(side).getByRole("button", { name: /^Au marché/ })).toHaveAttribute("aria-current", "true");
  });

  it("an agent that will not load offers Retry and a way back", async () => {
    const user = userEvent.setup();
    agents.getAgent.mockRejectedValueOnce(Object.assign(new Error("missing"), { response: { status: 404 } }));
    renderPage();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(en.agentRun.loadError);
    expect(screen.getByRole("link", { name: en.agentRun.back })).toHaveAttribute("href", "/agents");
    expect(screen.queryByRole("textbox")).toBeNull();
    // The page keeps its one h1: the agent's handle stands in for its name.
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1, name: "@tuteur" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: en.common.retry }));
    const h1 = await title();
    await waitFor(() => expect(h1).toHaveFocus());
    expect(agents.getAgent).toHaveBeenCalledTimes(2);
  });

  it("shows a quiet loading line first, under an h1", async () => {
    renderPage();
    expect(screen.getByText(en.common.loading)).toHaveAttribute("role", "status");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1, name: "@tuteur" })).toBeInTheDocument();
    await title();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("never shows corrections", async () => {
    const user = userEvent.setup();
    renderPage();
    await title();
    const side = screen.getByRole("navigation", { name: en.agentRun.sessionsTitle });
    await user.click(within(side).getByRole("button", { name: /^Être ou avoir/ }));
    const mine = await within(log()).findByText("Je suis mangé une pomme.");
    expect(mine.closest("[data-bubble]")).toHaveAttribute("data-bubble", "me");
    expect(log().querySelector("del, ins, s, .underline-wavy")).toBeNull();
    expect(within(log()).queryByText("J'ai mangé")).toBeNull();
    expect(within(log()).queryByRole("button", { name: en.chat.correction.notAMistake })).toBeNull();
  });

  it("a starter clicked while a session opens is not sent", async () => {
    const user = userEvent.setup();
    let open;
    assistant.getConversation.mockImplementation(
      (id) => new Promise((resolve) => { open = () => resolve({ data: { id, messages: structuredClone(THREADS[id]) } }); }),
    );
    renderPage();
    await title();
    const side = screen.getByRole("navigation", { name: en.agentRun.sessionsTitle });
    await user.click(within(side).getByRole("button", { name: /^Au marché/ }));
    await user.click(within(log()).getByRole("button", { name: STARTER }));
    expect(assistant.sendChatMessage).not.toHaveBeenCalled();

    open();
    expect(await within(log()).findByText("J'ai allé au marché.")).toBeInTheDocument();
    expect(within(log()).queryByText(STARTER)).toBeNull();
    expect(within(log()).queryByText(en.assistant.thinking)).toBeNull();
    // Once open, a message goes to that session.
    await user.type(field(), "Et hier ?{Enter}");
    expect(assistant.sendChatMessage).toHaveBeenCalledWith("Et hier ?", "conversation", 12, "tuteur");
  });

  it("a starter clicked while a new session starts is not sent", async () => {
    const user = userEvent.setup();
    renderPage();
    await title();
    let started;
    agents.startAgentRun.mockImplementation(
      () => new Promise((resolve) => { started = () => resolve({ data: { conversation_id: 4 } }); }),
    );
    await user.click(screen.getAllByRole("button", { name: en.agentRun.newSession })[0]);
    await user.click(within(log()).getByRole("button", { name: STARTER }));
    expect(assistant.sendChatMessage).not.toHaveBeenCalled();
    started();
    const fresh = screen.getAllByRole("button", { name: en.agentRun.newSession })[0];
    await waitFor(() => expect(fresh).not.toHaveAttribute("aria-disabled"));
    await user.click(within(log()).getByRole("button", { name: STARTER }));
    expect(assistant.sendChatMessage).toHaveBeenCalledWith(STARTER, "conversation", 4, "tuteur");
  });

  it("scrolls only when a turn is added or a session is opened", async () => {
    const user = userEvent.setup();
    const scroll = Element.prototype.scrollIntoView;
    renderPage();
    await title();
    expect(scroll).not.toHaveBeenCalled();

    // Two sessions with as many messages each: each opening scrolls once.
    const side = screen.getByRole("navigation", { name: en.agentRun.sessionsTitle });
    await user.click(within(side).getByRole("button", { name: /^Au marché/ }));
    await within(log()).findByText("J'ai allé au marché.");
    expect(scroll).toHaveBeenCalledTimes(1);
    await user.click(within(side).getByRole("button", { name: /^Être ou avoir/ }));
    await within(log()).findByText("Je suis mangé une pomme.");
    expect(scroll).toHaveBeenCalledTimes(2);

    // A new session empties the thread: nothing to scroll to.
    scroll.mockClear();
    await user.click(screen.getAllByRole("button", { name: en.agentRun.newSession })[0]);
    await waitFor(() => expect(within(log()).queryByText("Je suis mangé une pomme.")).toBeNull());
    expect(scroll).not.toHaveBeenCalled();
  });

  it("a list that will not refresh after a message says nothing", async () => {
    const user = userEvent.setup();
    renderPage();
    await title();
    agents.getAgentRuns.mockRejectedValue(new Error("offline"));
    await user.type(field(), "Bonjour{Enter}");
    await within(log()).findByText("je suis allé");
    expect(agents.getAgentRuns).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("alert")).toBeNull();
    // The earlier list stays.
    const side = screen.getByRole("navigation", { name: en.agentRun.sessionsTitle });
    expect(within(side).getByRole("button", { name: /^Au marché/ })).toBeInTheDocument();
  });

  it("lists a session once its first message is answered", async () => {
    const user = userEvent.setup();
    agents.getAgentRuns.mockResolvedValueOnce({ data: [] });
    renderPage();
    await title();
    const side = screen.getByRole("navigation", { name: en.agentRun.sessionsTitle });
    expect(within(side).getByText(en.agentRun.noSessions)).toBeInTheDocument();
    agents.getAgentRuns.mockResolvedValue({
      data: [{ id: 5, conversation_id: 15, title: "Le menu", started_at: "2026-12-17T08:00:00Z", message_count: 2 }],
    });
    assistant.sendChatMessage.mockResolvedValue({ data: { reply: "Bien sûr.", blocks: [], conversation_id: 15 } });
    const field = screen.getByRole("textbox");
    await user.type(field, "Un menu ?{Enter}");
    expect(await within(side).findByRole("button", { name: /^Le menu/ })).toHaveAttribute("aria-current", "true");

    // Its count follows the next message.
    agents.getAgentRuns.mockResolvedValue({
      data: [{ id: 5, conversation_id: 15, title: "Le menu", started_at: "2026-12-17T08:00:00Z", message_count: 4 }],
    });
    await user.type(field, "Et le prix ?{Enter}");
    expect(await within(side).findByRole("button", { name: /4 messages$/ })).toBeInTheDocument();
  });

  it("on wide screens the list says that New session waits, and how to call the agent in a chat", async () => {
    const user = userEvent.setup();
    renderPage();
    await title();
    const side = screen.getByRole("navigation", { name: en.agentRun.sessionsTitle });
    const fresh = within(side).getByRole("button", { name: en.agentRun.newSession });
    expect(fresh).not.toHaveAttribute("aria-disabled");
    expect(within(side).getByRole("link", { name: "Assistant" })).toHaveAttribute("href", "/assistant");
    assistant.sendChatMessage.mockReturnValue(new Promise(() => {}));
    await user.type(screen.getByRole("textbox"), "Bonjour{Enter}");
    expect(fresh).toHaveAttribute("aria-disabled", "true");
  });

  it("names a session of one message in the singular, and one without a title", async () => {
    const user = userEvent.setup();
    agents.getAgentRuns.mockResolvedValue({
      data: [{ id: 5, conversation_id: 15, title: "", started_at: "2026-12-17T08:00:00Z", message_count: 1 }],
    });
    renderPage();
    await title();
    await user.click(screen.getByRole("button", { name: `${en.agentRun.sessions} 1` }));
    const drawer = screen.getByRole("dialog", { name: en.agentRun.sessionsTitle });
    const item = within(drawer).getByRole("button", { name: new RegExp(en.agentRun.untitled) });
    expect(item).toHaveTextContent(/, 1 message$/);
    expect(item).not.toHaveTextContent("messages");
  });
});
