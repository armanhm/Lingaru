import { useTranslation } from "react-i18next";
import { useAuth } from "../../contexts/AuthContext";
import { isTcfLearner } from "../../lib/tcf";
import { HubTile } from "./HubTile";
import { hubItemsFor } from "./places";

/**
 * A hub page on the sky: the place's name and its tiles, filtered and ordered
 * for this learner (see `hubItemsFor`). `actions` maps an item's `action` to
 * its handler (the You hub's Log out).
 */
export function HubPage({ place, actions = {} }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const items = hubItemsFor(place, {
    mode: user?.mode || "general",
    language: user?.target_language || "fr",
    tcf: isTcfLearner(user),
  });

  return (
    <div className="mx-auto w-full max-w-3xl px-4 pt-6 pb-4 sm:px-6 sm:pt-10">
      <h1 className="m-0 mb-6 text-h1 text-fg">{t(`shell.places.${place}`)}</h1>
      {/* Side by side (sm up), every tile takes the tallest tile's height,
          across rows too: equal rows (auto-rows-fr), each tile filling its
          cell. A phone's single column keeps each tile's own height. */}
      <ul role="list" className="m-0 grid list-none gap-3 p-0 sm:auto-rows-fr sm:grid-cols-2">
        {items.map((item) => (
          <li key={item.to ?? item.action} className="min-w-0">
            <HubTile
              to={item.to}
              onClick={item.action ? actions[item.action] : undefined}
              icon={item.icon}
              label={t(item.labelKey)}
              line={t(item.lineKey)}
              className="h-full"
            />
          </li>
        ))}
      </ul>
    </div>
  );
}
