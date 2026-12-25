/**
 * Per-mode configuration: where the learner lands.
 *
 * Modes are an audience-tailored persona. They choose where the learner lands
 * and what leads each hub (exam mode leads Practice with exam practice, see
 * components/shell/places.js), but they never hide a place from the menu:
 *
 *   general , casual learners, land on Today.
 *   exam    , TCF / TEF prep, land on Today; Practice leads with exam prep.
 *   agentic , assistant-first, land on the Assistant (inside Ask).
 */

export const MODES = ["general", "exam", "agentic"];

// Each mode has:
//   landing:   where to send the learner when they open /
export const MODE_CONFIG = {
  general: {
    landing: "/today",
    accent: "primary",
  },

  exam: {
    landing: "/today",
    accent: "info",
  },

  agentic: {
    landing: "/assistant",
    accent: "accent",
  },
};

/** Where should "/" redirect for this mode? */
export function landingRouteForMode(mode) {
  return (MODE_CONFIG[mode] || MODE_CONFIG.general).landing;
}
