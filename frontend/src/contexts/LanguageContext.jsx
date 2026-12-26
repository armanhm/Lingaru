import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "./AuthContext";
import i18next, { SUPPORTED_LANGUAGES } from "../i18n";

/**
 * Bridges the user's saved `ui_language` (en / fr) into i18next's active
 * language and onto <html lang="..."> for accessibility.
 *
 * Resolution per render:
 *   - If user is authenticated and has a stored ui_language, use that.
 *   - Otherwise fall through to whatever i18next already detected
 *     (localStorage > navigator > "en"), set up in src/i18n.js.
 *
 * Mirrors ModeContext: a thin "user state -> DOM/i18n state" bridge.
 */

export function LanguageProvider({ children }) {
  const { user } = useAuth();
  const { i18n } = useTranslation();

  // On the shared instance: the hook's `i18n` is a new object after each change
  // of language, which would put a choice still being saved back at once.
  useEffect(() => {
    const target = user?.ui_language;
    if (target && SUPPORTED_LANGUAGES.includes(target) && i18next.language !== target) {
      i18next.changeLanguage(target);
    }
  }, [user?.ui_language]);

  useEffect(() => {
    document.documentElement.setAttribute("lang", i18n.language || "en");
  }, [i18n.language]);

  return children;
}
