import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../contexts/AuthContext";
import { MENTION_KEYS } from "./content";

/*
 * What an "@" can summon, as the list, the preview and the bubbles show it:
 * { key, label, hint }, in the interface's language. A hint that names the
 * language learned has a second wording for a learner of English (`hint_en`).
 */
export default function useMentions() {
  const { t } = useTranslation();
  const { user } = useAuth();
  const context = user?.target_language === "en" ? "en" : undefined;
  return useMemo(
    () =>
      MENTION_KEYS.map((key) => ({
        key,
        label: t(`assistant.mentions.${key}.label`),
        hint: t(`assistant.mentions.${key}.hint`, { context }),
      })),
    [t, context],
  );
}
