import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";

/*
 * Grammar Coach leading its page. The API client is a stand-in: the coach's
 * addresses answer from the kit's made-up coach (kit/fixtures/coach.js), so a
 * session is remembered as the server remembers it, and `answers` lets one test
 * change one address. Nothing calls a real AI.
 */

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
const auth = vi.hoisted(() => ({ user: { target_language: "fr" } }));
vi.mock("../../api/client", () => ({ default: api }));
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("../../components/AudioPlayButton", () => ({ default: () => null }));

import { coachServer } from "../../kit/fixtures/coach";
import { dropAllUnsent } from "../../lib/unsentChat";
import AgentRun from "../AgentRun";

const AGENT = {
  slug: "grammar-coach", name: "Grammar Coach", tagline: "Une règle à la fois", mode: "grammar_explanation",
  suggested_questions: ["Quand dit-on « en » ?"],
};
const COACH = "/agents/coach/";
const failure = (status, data = {}) => Object.assign(new Error("made-up"), { response: { status, data } });

let server;
let answers; // { "post /agents/coach/": (body) => data or a promise } for one test
let calls;

function serve(method, url, body) {
  calls.push([method, url, body]);
  const own = answers[`${method} ${url}`];
  if (own) return own(body);
  const data = server.answer(method, url, body);
  if (data !== undefined) return data;
  if (url === "/agents/grammar-coach/start/") return { conversation_id: 3 };
  if (url === "/agents/grammar-coach/") return AGENT;
  throw failure(404);
}

const made = (method, url) => calls.filter(([m, u]) => m === method && u === url).map(([, , body]) => body);
const answered = () => calls.filter(([, url]) => url.endsWith("/answer/")).map(([, , body]) => body);

async function open(options, route = "grammar-coach") {
  if (options) server = coachServer(options);
  const page = render(
    <MemoryRouter initialEntries={[`/agents/${route}`]}>
      <Routes>
        <Route path="/agents/:slug" element={<AgentRun />} />
        <Route path="/agents" element={<p>all agents</p>} />
      </Routes>
    </MemoryRouter>,
  );
  await screen.findByRole("heading", { level: 1, name: "Grammar Coach" });
  return page;
}

const button = (name) => screen.getByRole("button", { name });
const press = async (name) => userEvent.click(await screen.findByRole("button", { name }));
const card = (prompt) => screen.findByRole("region", { name: prompt });
const start = async () => {
  await press(en.coach.start);
  await screen.findByRole("button", { name: en.coach.practise });
};
const practise = async () => {
  await start();
  await press(en.coach.practise);
  await card("Elle ___ partie hier.");
};
const next = () => press(new RegExp(`^(${en.grammar.drill.next}|${en.grammar.drill.seeResults})$`));

/** The whole first round: the third answer is wrong. */
async function finishRound() {
  await press("est");
  await next();
  await userEvent.type(await screen.findByRole("textbox", { name: en.grammar.drill.label.fill_blank }), "est allée{Enter}");
  await next();
  await press("ont");
  await next();
  await userEvent.type(await screen.findByRole("textbox", { name: en.grammar.drill.label.error_detect }), "avons{Enter}");
  await next();
  await press("venu");
  await next();
}

beforeAll(() => {
  // A newer Chromium answers with a promise, which an effect must not return.
  Element.prototype.scrollIntoView = vi.fn(async () => {});
});

beforeEach(() => {
  localStorage.clear();
  dropAllUnsent?.();
  server = coachServer();
  answers = {};
  calls = [];
  auth.user = { target_language: "fr" };
  api.get.mockImplementation(async (url) => ({ data: await serve("get", url) }));
  api.post.mockImplementation(async (url, body) => ({ data: await serve("post", url, body) }));
});

afterEach(async () => {
  vi.useRealTimers();
  await i18n.changeLanguage("en");
});

describe("the plan", () => {
  it("is there at once, and opening creates nothing", async () => {
    await open();
    expect(screen.getByRole("heading", { name: "Today: Le passé composé avec être" })).toBeInTheDocument();
    expect(screen.getByText("You missed it 3 times lately.")).toBeInTheDocument();
    for (const name of [en.coach.start, en.coach.another, en.coach.ask]) expect(button(name)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: en.coach.continue })).toBeNull();
    expect(calls.every(([method]) => method === "get")).toBe(true);
  });

  it.each([
    ["missed", 1, "You missed it lately.", "Tu t'es trompé dessus récemment."],
    ["missed", 4, "You missed it 4 times lately.", "Tu t'es trompé dessus 4 fois récemment."],
    ["due", 0, "Time to look at it again.", "C'est le moment de le revoir."],
    ["new", 0, "New for you.", "Nouveau pour toi."],
    ["weakest", 0, "Let's keep it fresh.", "Pour ne pas l'oublier."],
  ])("says why: %s, %i", async (why, times, english, french) => {
    const point = { slug: "imparfait", title: "L'imparfait", cefr_level: "A2", why, times };
    answers[`get ${COACH}`] = () => ({ check: false, point, others: [], open: null });
    await open();
    expect(screen.getByText(english)).toBeInTheDocument();
    await act(() => i18n.changeLanguage("fr"));
    expect(screen.getByRole("heading", { name: "Aujourd'hui : L'imparfait" })).toBeInTheDocument();
    expect(screen.getByText(french)).toBeInTheDocument();
  });

  it("has the buttons and the check in French", async () => {
    await i18n.changeLanguage("fr");
    await open({ check: true });
    expect(screen.getByText("Trouvons tes points faibles : 8 questions courtes.")).toBeInTheDocument();
    expect(button("Commencer")).toBeInTheDocument();
    expect(button("Juste poser une question")).toBeInTheDocument();
    expect(fr.coach).toMatchObject({
      another: "Un autre point", continue: "Continuer", practise: "S'entraîner : 5 questions",
      more: "5 autres questions", dontKnow: "Je ne sais pas", stop: "S'arrêter là",
    });
  });

  it("offers three other points and the library", async () => {
    await open();
    await press(en.coach.another);
    const list = screen.getByRole("list", { name: en.coach.another });
    expect(within(list).getAllByRole("button")).toHaveLength(3);
    expect(screen.getByRole("link", { name: en.coach.library })).toHaveAttribute("href", "/grammar/library");
    await userEvent.click(within(list).getByRole("button", { name: /L'imparfait/ }));
    await screen.findByRole("button", { name: en.coach.practise });
    expect(made("post", COACH)).toEqual([{ topic: "imparfait" }]);
  });

  it("gives way to the ordinary page when it does not load", async () => {
    answers[`get ${COACH}`] = () => { throw failure(500); };
    await open();
    expect(screen.queryByText(/^Today:/)).toBeNull();
    expect(button("Quand dit-on « en » ?")).toBeInTheDocument();
    expect(made("post", "/agents/grammar-coach/start/")).toHaveLength(1);
  });

  it.each([["a learner of English", "en", "grammar-coach"], ["another agent", "fr", "verb-studio"]])(
    "is not asked for: %s",
    async (_, language, slug) => {
      auth.user = { target_language: language };
      answers[`get /agents/${slug}/`] = () => ({ ...AGENT, slug });
      answers[`get /agents/${slug}/runs/`] = () => [];
      answers[`post /agents/${slug}/start/`] = () => ({ conversation_id: 3 });
      await open(null, slug);
      expect(made("get", COACH)).toHaveLength(0);
      expect(made("post", `/agents/${slug}/start/`)).toHaveLength(1);
    },
  );
});

describe("the start", () => {
  it("shows the writing sign, then the explanation and the practice button", async () => {
    let write;
    const body = () => server.answer("post", COACH, { topic: "passe-compose-etre" });
    answers[`post ${COACH}`] = () => new Promise((resolve) => { write = () => resolve(body()); });
    await open();
    await press(en.coach.start);
    expect(await screen.findByText(en.assistant.thinking)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: en.coach.start })).toBeNull();
    await act(async () => write());
    expect(await screen.findByText(/prend l'auxiliaire/)).toBeInTheDocument();
    expect(screen.queryByText(en.assistant.thinking)).toBeNull();
    expect(button(en.coach.practise)).toHaveFocus();
  });

  it("asks again while another tab is having it written", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 100 });
    let times = 0;
    answers[`post ${COACH}`] = (given) => {
      times += 1;
      if (times < 3) throw failure(409, { code: "starting" });
      return server.answer("post", COACH, given);
    };
    await open();
    await press(en.coach.start);
    await screen.findByRole("button", { name: en.coach.practise }, { timeout: 8000 });
    expect(times).toBe(3);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("can be tried again when it fails", async () => {
    let fails = true;
    answers[`post ${COACH}`] = (given) => {
      if (fails) throw failure(502);
      return server.answer("post", COACH, given);
    };
    await open();
    await press(en.coach.start);
    expect(await screen.findByRole("alert")).toHaveTextContent(en.coach.error);
    fails = false;
    await press(en.common.retry);
    await screen.findByRole("button", { name: en.coach.practise });
  });

  it("shows the coach's words as text: no quiz, no HTML", async () => {
    const quiz = '```quiz\n{"questions":[{"question":"?","options":["a","b"],"correct":0}]}\n```';
    answers[`post ${COACH}`] = (given) => {
      const body = server.answer("post", COACH, given);
      body.messages[0].content = `Voici <img src="x" alt="made up"> la règle.\n\n${quiz}`;
      return body;
    };
    const { container } = await open();
    await start();
    expect(container.querySelector("img[alt='made up']")).toBeNull();
    expect(screen.queryByRole("button", { name: "a" })).toBeNull();
  });
});

describe("a round", () => {
  it("is answered by mouse, by key and by typing", async () => {
    await open();
    await practise();
    expect(screen.getByText("Question 1 of 5")).toBeInTheDocument();
    await userEvent.keyboard("2");
    expect(await screen.findByText(en.exercise.feedback.right)).toBeInTheDocument();
    await userEvent.keyboard("{Enter}");
    const field = await screen.findByRole("textbox", { name: en.grammar.drill.label.fill_blank });
    expect(field).toHaveFocus();
    await userEvent.type(field, "est allée{Enter}");
    await next();
    await press("sont");
    await screen.findByText(en.exercise.feedback.right);
    expect(answered().map((a) => a.user_answer)).toEqual(["est", "est allée", "sont"]);
  });

  it("shows the verdict at once and the reason when it comes", async () => {
    let say;
    await open();
    await practise();
    const { conversation_id: id } = made("post", COACH) && [...server.sessions.values()].map((s) => ({ conversation_id: s.id }))[0];
    answers[`post ${COACH}${id}/reason/`] = () => new Promise((resolve) => { say = resolve; });
    await press("ont");
    expect(await screen.findByText(en.exercise.feedback.wrong)).toBeInTheDocument();
    expect(screen.getByText("Partir se conjugue avec être au passé composé.")).toBeInTheDocument();
    await waitFor(() => expect(say).toBeTruthy());
    await act(async () => say({ reason: "Tu as pris **avoir**." }));
    const reason = (await screen.findByText("avoir")).closest("[role=status]");
    expect(reason).toHaveTextContent("Tu as pris avoir.");
    expect(made("post", `${COACH}${id}/reason/`)).toEqual([{ item_id: 11 }]);
  });

  it("says nothing when no reason comes, and asks for none after a right answer", async () => {
    await open({ usedUp: true });
    await practise();
    await press("est");
    await next();
    await userEvent.type(await screen.findByRole("textbox", { name: en.grammar.drill.label.fill_blank }), "a allé{Enter}");
    await screen.findByText(en.exercise.feedback.wrong);
    const asked = () => calls.filter(([, url]) => url.endsWith("/reason/"));
    await waitFor(() => expect(asked()).toHaveLength(1));
    expect(asked()[0][2]).toEqual({ item_id: 12 });
    expect(screen.queryByRole("alert")).toBeNull();
    expect(document.querySelector("[data-coach-reason]")).toBeEmptyDOMElement();
  });

  it("'I don't know' sends an empty answer and shows the right one", async () => {
    await open();
    await practise();
    await press(en.coach.dontKnow);
    expect(await screen.findByText(en.exercise.feedback.noAnswer)).toBeInTheDocument();
    expect(answered()).toEqual([{ drill_item_id: 11, user_answer: "" }]);
    expect(calls.some(([, url]) => url.endsWith("/reason/"))).toBe(false);
    expect(screen.queryByRole("button", { name: en.coach.dontKnow })).toBeNull();
  });

  it("an answer that did not go can be sent again and counts once", async () => {
    await open();
    await practise();
    const at = [...server.sessions.values()][0].rounds[0].session_id;
    const url = `/grammar/sessions/${at}/answer/`;
    answers[`post ${url}`] = (given) => {
      server.answer("post", url, given); // stored, but its answer is lost
      throw new Error("Network Error");
    };
    await press("est");
    expect(await screen.findByText(en.grammar.drill.answerError)).toBeInTheDocument();
    delete answers[`post ${url}`];
    await press(en.common.retry);
    expect(await screen.findByText(en.exercise.feedback.right)).toBeInTheDocument();
    expect(Object.keys([...server.sessions.values()][0].rounds[0].given)).toEqual(["11"]);
  });

  it("ends with the score, what to look at again and the three choices", async () => {
    await open();
    await practise();
    await finishRound();
    expect(await screen.findByRole("heading", { name: "4 of 5 right" })).toBeInTheDocument();
    const again = screen.getByRole("list", { name: en.coach.lookAgain });
    expect(within(again).getAllByRole("listitem")).toHaveLength(1);
    expect(again).toHaveTextContent("Ils ___ nés à Lyon.");
    expect(again).toHaveTextContent("sont");
    expect(button(en.coach.another)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: en.coach.stop })).toHaveAttribute("href", "/agents");
    await press(en.coach.more);
    expect(await screen.findByText("Question 1 of 5")).toBeInTheDocument();
  });

  it("'Another point' goes on in the same session", async () => {
    await open();
    await practise();
    await finishRound();
    await press(en.coach.another);
    await userEvent.click(within(screen.getByRole("list", { name: en.coach.another })).getByRole("button", { name: /plus-que-parfait/ }));
    await screen.findByRole("button", { name: en.coach.practise });
    expect(server.sessions.size).toBe(1);
  });

  it("a score that could not be saved can be saved again", async () => {
    await open();
    await practise();
    const at = [...server.sessions.values()][0].rounds[0].session_id;
    let fails = true;
    answers[`post /grammar/sessions/${at}/complete/`] = () => {
      if (fails) throw failure(502);
      return server.answer("post", `/grammar/sessions/${at}/complete/`);
    };
    await finishRound();
    expect(await screen.findByText(en.grammar.drill.completeError)).toBeInTheDocument();
    fails = false;
    await press(en.common.retry);
    expect(await screen.findByRole("heading", { name: "4 of 5 right" })).toBeInTheDocument();
  });
});

describe("the check", () => {
  it("has eight questions and leads to the first point missed", async () => {
    await open({ check: true });
    await press(en.coach.start);
    expect(await screen.findByText("Question 1 of 8")).toBeInTheDocument();
    expect(made("post", COACH)).toEqual([{ topic: null }]);
    for (let i = 0; i < 8; i += 1) {
      await press(en.coach.dontKnow);
      await next();
    }
    expect(await screen.findByRole("heading", { name: "0 of 8 right" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: en.coach.more })).toBeNull();
    expect(screen.getByRole("heading", { name: "Today: Le passé composé avec être" })).toBeInTheDocument();
    await press(en.coach.start);
    await screen.findByRole("button", { name: en.coach.practise });
    expect(server.sessions.size).toBe(1);
  });
});

describe("typing to the coach", () => {
  const field = () => screen.getByRole("textbox", { name: en.agentRun.fieldLabel });

  it("leaves the round where it is", async () => {
    await open();
    await practise();
    await press("est");
    await next();
    const answer = await screen.findByRole("textbox", { name: en.grammar.drill.label.fill_blank });
    await userEvent.type(answer, "est al");
    await userEvent.type(field(), "Un indice ?{Enter}");
    expect(await screen.findByText(/est au féminin/)).toBeInTheDocument();
    expect(screen.getByText("Question 2 of 5")).toBeInTheDocument();
    expect(answer).toHaveValue("est al");
    const [sent] = made("post", "/assistant/chat/");
    expect(sent).toMatchObject({ agent_slug: "grammar-coach", question_shown: true });
    expect(sent.conversation_id).toBe([...server.sessions.keys()][0]);
  });

  it("says that the next question is not on screen yet after a verdict", async () => {
    await open();
    await practise();
    await press("ont");
    await screen.findByText(en.exercise.feedback.wrong);
    await userEvent.type(field(), "Pourquoi ?{Enter}");
    await waitFor(() => expect(made("post", "/assistant/chat/")).toHaveLength(1));
    expect(made("post", "/assistant/chat/")[0].question_shown).toBe(false);
    await next();
    await userEvent.type(field(), "Et ici ?{Enter}");
    await waitFor(() => expect(made("post", "/assistant/chat/")).toHaveLength(2));
    expect(made("post", "/assistant/chat/")[1].question_shown).toBe(true);
  });

  it("gives the words back when the AI plans are used up, and the round goes on", async () => {
    await open({ usedUp: true });
    await practise();
    await userEvent.type(field(), "Un indice ?{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent(en.assistant.errors.unavailable);
    expect(field()).toHaveValue("Un indice ?");
    await press("est");
    expect(await screen.findByText(en.exercise.feedback.right)).toBeInTheDocument();
  });

  it("'Just ask a question' leads to the field, and the first message makes the session", async () => {
    await open();
    await press(en.coach.ask);
    expect(field()).toHaveFocus();
    await userEvent.type(field(), "Quand dit-on « en » ?{Enter}");
    await screen.findByText(/est au féminin/);
    expect(made("post", "/assistant/chat/")[0]).toMatchObject({ conversation_id: null, agent_slug: "grammar-coach" });
    expect(screen.queryByText(/^Today:/)).toBeNull();
    expect(made("post", "/agents/grammar-coach/start/")).toHaveLength(0);
  });
});

describe("two things at once", () => {
  const field = () => screen.getByRole("textbox", { name: en.agentRun.fieldLabel });
  const sessions = () => screen.getByRole("navigation", { name: en.agentRun.sessionsTitle });
  const pick = async (name) => userEvent.click(within(sessions()).getByRole("button", { name }));
  const first = () => [...server.sessions.values()][0];
  const OTHER = { id: 1, conversation_id: 31, title: "Autre session", started_at: "2026-12-16T18:30:00Z", message_count: 2 };
  /** Holds one address until `go()`, or `go(error)`. */
  function hold(address, reply) {
    let go;
    answers[address] = (body) => new Promise((resolve, reject) => {
      go = (err) => (err ? reject(err) : resolve(reply(body)));
    });
    return (err) => act(async () => go(err));
  }

  it("a step waits for the reply to a typed message, which is not lost", async () => {
    await open();
    await start();
    const go = hold("post /assistant/chat/", (body) => server.answer("post", "/assistant/chat/", body));
    await userEvent.type(field(), "Pourquoi ?{Enter}");
    expect(button(en.coach.practise)).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(button(en.coach.practise));
    expect(first().rounds).toHaveLength(0);
    await go();
    expect(await screen.findByText(/est au féminin/)).toBeInTheDocument();
    expect(field()).toBeEnabled();
    await press(en.coach.practise);
    await card("Elle ___ partie hier.");
  });

  it("a late verdict leaves a learner who types to the coach alone", async () => {
    await open();
    await practise();
    const url = `/grammar/sessions/${first().rounds[0].session_id}/answer/`;
    const go = hold(`post ${url}`, (body) => server.answer("post", url, body));
    await press("ont");
    await userEvent.type(field(), "Pour");
    await go();
    await screen.findByText(en.exercise.feedback.wrong);
    expect(field()).toHaveFocus();
    await userEvent.keyboard("quoi donc");
    expect(field()).toHaveValue("Pourquoi donc");
    expect(screen.getByText(en.exercise.feedback.wrong)).toBeInTheDocument();
  });

  it("an answer that is on its way or did not go is no question to help with", async () => {
    await open();
    await practise();
    const url = `/grammar/sessions/${first().rounds[0].session_id}/answer/`;
    answers[`post ${url}`] = (body) => {
      server.answer("post", url, body);
      throw new Error("Network Error");
    };
    await press("est");
    await screen.findByText(en.grammar.drill.answerError);
    await userEvent.type(field(), "Pourquoi ?{Enter}");
    await waitFor(() => expect(made("post", "/assistant/chat/")).toHaveLength(1));
    expect(made("post", "/assistant/chat/")[0].question_shown).toBe(false);
  });

  it("the end shows although another session could not be opened meanwhile", async () => {
    answers["get /agents/grammar-coach/runs/"] = () => [OTHER];
    answers[`get ${COACH}31/`] = () => { throw failure(500); };
    await open();
    await practise();
    const url = `${COACH}${first().id}/`;
    const go = hold(`get ${url}`, () => server.answer("get", url));
    await finishRound();
    await waitFor(() => expect(first().rounds[0].completed).toBe(true));
    await pick(/^Autre session/);
    await screen.findByText(en.agentRun.resumeError);
    await go();
    expect(await screen.findByRole("heading", { name: "4 of 5 right" })).toBeInTheDocument();
  });

  it("a session left while it was being written does not keep the page busy", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 100 });
    const body = server.answer("post", COACH, { topic: "imparfait" });
    let times = 0;
    answers["get /agents/grammar-coach/runs/"] = () => [{ ...OTHER, conversation_id: 32, title: "En cours" }, OTHER].map((r, i) => ({ ...r, id: i + 1 }));
    answers[`get ${COACH}32/`] = () => {
      times += 1;
      if (times < 2) throw failure(409, { code: "starting" });
      return body;
    };
    answers[`get ${COACH}31/`] = () => { throw failure(500); };
    await open();
    await pick(/^En cours/);
    await screen.findByText(en.assistant.thinking);
    await pick(/^Autre session/);
    await screen.findByText(en.agentRun.resumeError);
    await waitFor(() => expect(screen.queryByText(en.assistant.thinking)).toBeNull(), { timeout: 5000 });
    expect(field()).toBeEnabled();
  });

  it("shows the explanation of a point another tab went on to", async () => {
    await open();
    await practise();
    const { id, rounds: [round] } = first();
    round.completed = true;
    server.answer("post", `${COACH}${id}/topic/`, { topic: "imparfait" });
    first().messages.at(-1).content = "La règle de l'imparfait.";
    await press("est");
    expect(await screen.findByText("La règle de l'imparfait.")).toBeInTheDocument();
    expect(button(en.coach.practise)).toBeInTheDocument();
  });
});

describe("coming back", () => {
  async function leftAtTheSecondQuestion() {
    const { unmount } = await open();
    await practise();
    await press("est");
    await screen.findByText(en.exercise.feedback.right);
    unmount();
  }

  it("by Continue, at the place that was left", async () => {
    await leftAtTheSecondQuestion();
    await open();
    // The session is on today's point: one button leads to it.
    expect(screen.queryByRole("button", { name: en.coach.start })).toBeNull();
    await press(en.coach.continue);
    expect(await screen.findByText("Question 2 of 5")).toBeInTheDocument();
    expect(screen.getByText(/prend l'auxiliaire/)).toBeInTheDocument();
  });

  it("by the list", async () => {
    await leftAtTheSecondQuestion();
    await open();
    const sessions = screen.getByRole("navigation", { name: en.agentRun.sessionsTitle });
    await userEvent.click(within(sessions).getByRole("button", { name: /^Le passé composé avec être/ }));
    expect(await screen.findByText("Question 2 of 5")).toBeInTheDocument();
  });

  const LISTED = [
    { id: 1, conversation_id: 31, title: "Quand dit-on « en » ?", started_at: "2026-12-16T18:30:00Z", message_count: 0 },
  ];
  const pick = async (name) =>
    userEvent.click(within(screen.getByRole("navigation", { name: en.agentRun.sessionsTitle })).getByRole("button", { name }));

  it("a session that will not open frees the page from the one being written", async () => {
    let write;
    answers[`post ${COACH}`] = () => new Promise((resolve) => { write = resolve; });
    answers["get /agents/grammar-coach/runs/"] = () => LISTED;
    answers["get /assistant/conversations/31/"] = () => { throw failure(500); };
    await open();
    await press(en.coach.start);
    await screen.findByText(en.assistant.thinking);
    await pick(/^Quand dit-on/);
    expect(await screen.findByText(en.agentRun.resumeError)).toBeInTheDocument();
    await act(async () => write(server.answer("post", COACH, { topic: "passe-compose-etre" })));
    expect(await screen.findByRole("button", { name: en.coach.start })).toBeInTheDocument();
    expect(screen.queryByText(/prend l'auxiliaire/)).toBeNull();
  });

  it("a session whose explanation is still being written shows the writing sign", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true, advanceTimeDelta: 100 });
    const body = server.answer("post", COACH, { topic: "imparfait" });
    let times = 0;
    answers["get /agents/grammar-coach/runs/"] = () => LISTED;
    answers[`get ${COACH}31/`] = () => {
      times += 1;
      if (times < 2) throw failure(409, { code: "starting" });
      return body;
    };
    await open();
    await pick(/^Quand dit-on/);
    expect(await screen.findByText(en.assistant.thinking)).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: en.coach.practise }, { timeout: 5000 })).toBeInTheDocument();
  });

  it("an ordinary session from the list has no round", async () => {
    answers["get /agents/grammar-coach/runs/"] = () => [
      { id: 1, conversation_id: 31, title: "Quand dit-on « en » ?", started_at: "2026-12-16T18:30:00Z", message_count: 2 },
    ];
    answers["get /assistant/conversations/31/"] = () => ({
      messages: [{ id: 1, role: "user", content: "Bonjour" }, { id: 2, role: "assistant", content: "Salut !" }],
    });
    await open();
    const sessions = screen.getByRole("navigation", { name: en.agentRun.sessionsTitle });
    await userEvent.click(within(sessions).getByRole("button", { name: /^Quand dit-on/ }));
    expect(await screen.findByText("Salut !")).toBeInTheDocument();
    expect(screen.queryByText(/^Today:/)).toBeNull();
    expect(screen.queryByRole("button", { name: en.coach.practise })).toBeNull();
  });

  it("New session shows a fresh plan and creates nothing", async () => {
    await open();
    await practise();
    const before = calls.length;
    await userEvent.click(screen.getAllByRole("button", { name: en.agentRun.newSession })[0]);
    expect(await screen.findByRole("button", { name: en.coach.continue })).toBeInTheDocument();
    expect(calls.slice(before).every(([method]) => method === "get")).toBe(true);
    expect(server.sessions.size).toBe(1);
  });
});
