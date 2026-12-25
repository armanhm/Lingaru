/*
 * The cards of the first page a learner can move and hide: their ids (as in
 * `TODAY_WIDGET_IDS`, backend/apps/users/serializers.py), the defaults of each
 * mode, and how a saved choice (`user.preferences.today_widgets`) is read. The
 * session card is always there, so it is not one of them.
 */
export const CARD_IDS = ["path", "compass", "days", "word_of_day", "tcf", "flashcards", "quick_ask"];

const KNOWN = new Set(CARD_IDS);
// Ids saved before the dashboard, and the card each became; the daily goal is
// the ring of the session card now.
const BECAME = { rhythm: "days", readiness: "tcf" };

const DEFAULTS = {
  general: { order: CARD_IDS, hidden: ["quick_ask"] },
  exam: { order: ["path", "compass", "days", "tcf", "word_of_day", "flashcards", "quick_ask"], hidden: ["quick_ask"] },
  agentic: { order: ["path", "compass", "days", "quick_ask", "word_of_day", "tcf", "flashcards"], hidden: [] },
};

const asList = (value) => (Array.isArray(value) ? value : []);

export function resolveCards(user) {
  const defaults = DEFAULTS[user?.mode] ?? DEFAULTS.general;
  const saved = user?.preferences?.today_widgets;
  const isCustomized = Boolean(saved) && typeof saved === "object" && !Array.isArray(saved);
  const choice = isCustomized ? saved : {};

  // An old id counts only where its new one is not saved as well.
  const named = new Set([...asList(choice.order), ...asList(choice.hidden)]);
  const read = (ids) => {
    const mapped = asList(ids).map((id) => (BECAME[id] ? (named.has(BECAME[id]) ? null : BECAME[id]) : id));
    return [...new Set(mapped.filter((id) => KNOWN.has(id)))];
  };

  // A card the saved order does not know goes after its neighbour of the defaults.
  const order = read(choice.order);
  defaults.order.forEach((id, i) => {
    if (order.includes(id)) return;
    order.splice(i === 0 ? 0 : order.indexOf(defaults.order[i - 1]) + 1, 0, id);
  });
  const hidden = Array.isArray(choice.hidden) ? read(choice.hidden) : [...defaults.hidden];
  return { order, hidden, visible: order.filter((id) => !hidden.includes(id)), isCustomized };
}
