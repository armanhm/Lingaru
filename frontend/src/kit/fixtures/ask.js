import { assistantRoutes } from "./assistant";
import { coachServer } from "./coach";

// The Ask place's made-up answers. Placed first in ROUTES (index.js), so
// they answer before the general ones (learningRoutes answers every agent's
// runs with none).

// Two earlier sessions with the made-up agent, newest first, so a run's
// side list and Sessions drawer have something to show.
const RUNS = [
  { id: 2, conversation_id: 31, title: "Le passé composé au marché", started_at: "2026-12-16T18:30:00Z", message_count: 6 },
  { id: 1, conversation_id: 30, title: "Être ou avoir ?", started_at: "2026-12-12T09:15:00Z", message_count: 4 },
];

// Grammar Coach remembers what the frame's learner does with it. A frame's
// address can choose the learner: ?coach=new knows nothing about them yet (the
// check), ?coach=used-up has no AI left.
const COACH_AGENT = {
  slug: "grammar-coach",
  name: "Grammar Coach",
  tagline: "Explique une règle, puis te fait pratiquer.",
  description: "",
  mode: "grammar_explanation",
  suggested_questions: ["Quand dit-on « en » et quand dit-on « y » ?"],
};
let coach = null;
function theCoach() {
  if (!coach) {
    const frame = new URLSearchParams(window.location.search).get("frame") ?? "";
    const kind = new URLSearchParams(frame.split("?")[1]).get("coach");
    coach = coachServer({ check: kind === "new", usedUp: kind === "used-up" });
  }
  return coach;
}
const tutorReply = assistantRoutes.find((r) => r.method === "post" && r.path === "/assistant/chat/").reply;
const coached = (method, path) => ({ method, path, reply: ({ url, body }) => theCoach().answer(method, url, body) });

export const askRoutes = [
  { method: "get", path: "/agents/grammar-coach/", reply: () => COACH_AGENT },
  coached("get", /^\/agents\/(coach\/(\d+\/)?|grammar-coach\/runs\/)$/),
  coached("post", /^\/agents\/coach\/(\d+\/(round|topic|reason)\/)?$/),
  // The coach's rounds have numbers from 100 on; the drill page's own are smaller.
  coached("post", /^\/grammar\/sessions\/\d{3,}\/(answer|complete)\/$/),
  {
    method: "post",
    path: "/assistant/chat/",
    reply: (asked) =>
      asked.body?.agent_slug === "grammar-coach" ? theCoach().answer("post", asked.url, asked.body) : tutorReply(asked),
  },
  { method: "get", path: /^\/agents\/[^/]+\/runs\/$/, reply: () => RUNS },
];
