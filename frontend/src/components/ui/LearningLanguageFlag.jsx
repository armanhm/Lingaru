import { useTranslation } from "react-i18next";
import { Badge } from "./Badge";

/**
 * Read-only pill with the user's current target_language code ("FR", "EN").
 * Sits next to the logo in the layout header on every authed page.
 * Its accessible name is the sentence "Currently learning <language name>"; hovering shows a
 * tooltip explaining how to change it (Settings). An unknown code is shown
 * upper-cased and is its own name, so a future language never breaks the
 * layout.
 */
export function LearningLanguageFlag({ language }) {
  const { t } = useTranslation();
  if (!language) return null;
  const name = t(`languages.${language}`, { defaultValue: language });
  return (
    <Badge
      role="img"
      aria-label={t("layout.learningLanguageAria", { language: name })}
      title={t("layout.learningLanguageTooltip", { language: name })}
      className="ml-1 select-none"
    >
      {language.toUpperCase()}
    </Badge>
  );
}
