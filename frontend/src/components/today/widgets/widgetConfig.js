/*
 * Widget registry and mode-aware layout resolution for Today's Bento board.
 *
 * Keeps the 5 widget IDs aligned with backend `TODAY_WIDGET_IDS` in
 * `apps/users/serializers.py` and resolves `user.preferences.today_widgets`
 * against mode defaults (`general`, `exam`, `agentic`).
 */

export const ALL_WIDGET_IDS = [
  "daily_goal",
  "word_of_day",
  "rhythm",
  "readiness",
  "quick_ask",
];

const VALID_IDS = new Set(ALL_WIDGET_IDS);

export const MODE_DEFAULTS = {
  general: {
    order: ["daily_goal", "word_of_day", "rhythm", "readiness", "quick_ask"],
    hidden: ["readiness", "quick_ask"],
  },
  exam: {
    order: ["readiness", "daily_goal", "word_of_day", "rhythm", "quick_ask"],
    hidden: ["rhythm", "quick_ask"],
  },
  agentic: {
    order: ["quick_ask", "daily_goal", "word_of_day", "rhythm", "readiness"],
    hidden: ["rhythm", "readiness"],
  },
};

export function effectiveMode(user) {
  const mode = user?.mode;
  if (mode === "exam" || mode === "agentic") return mode;
  return "general";
}

function uniqueValid(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const id of list) {
    if (typeof id === "string" && VALID_IDS.has(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

export function resolveWidgets(user) {
  const defaults = MODE_DEFAULTS[effectiveMode(user)];
  const saved = user?.preferences?.today_widgets;

  if (!saved || typeof saved !== "object") {
    const hiddenSet = new Set(defaults.hidden);
    return {
      order: [...defaults.order],
      hidden: [...defaults.hidden],
      visible: defaults.order.filter((id) => !hiddenSet.has(id)),
      isCustomized: false,
    };
  }

  const baseOrder = uniqueValid(saved.order);
  const inOrder = new Set(baseOrder);
  const order = [...baseOrder, ...defaults.order.filter((id) => !inOrder.has(id))];
  const hidden = Array.isArray(saved.hidden) ? uniqueValid(saved.hidden) : [...defaults.hidden];
  const hiddenSet = new Set(hidden);

  return {
    order,
    hidden,
    visible: order.filter((id) => !hiddenSet.has(id)),
    isCustomized: true,
  };
}
