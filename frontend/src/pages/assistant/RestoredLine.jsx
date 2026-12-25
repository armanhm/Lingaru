import { useTranslation } from "react-i18next";

/*
 * Says, for a screen reader, that words left unsent are back in the field when
 * a chat page opens again. The line is there, empty, before it speaks.
 */
export function RestoredLine({ restored }) {
  const { t } = useTranslation();
  return <p role="status" className="sr-only">{restored ? t("assistant.restored") : ""}</p>;
}
