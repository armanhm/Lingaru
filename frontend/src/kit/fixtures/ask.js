// The Ask place's made-up answers. Placed first in ROUTES (index.js), so
// they answer before the general ones (learningRoutes answers every agent's
// runs with none).

// Two earlier sessions with the made-up agent, newest first, so a run's
// side list and Sessions drawer have something to show.
const RUNS = [
  { id: 2, conversation_id: 31, title: "Le passé composé au marché", started_at: "2026-12-16T18:30:00Z", message_count: 6 },
  { id: 1, conversation_id: 30, title: "Être ou avoir ?", started_at: "2026-12-12T09:15:00Z", message_count: 4 },
];

export const askRoutes = [{ method: "get", path: /^\/agents\/[^/]+\/runs\/$/, reply: () => RUNS }];
