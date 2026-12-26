import { useTranslation } from "react-i18next";
import { Button, Dialog } from "../../components/ui";

// Asks before the language to learn changes. `learning` is useLanguageSwitch.
export default function LanguageSwitchDialog({ learning }) {
  const { t } = useTranslation();
  const { targetLanguage, pendingLanguage, confirmLanguageSwitch, cancelLanguageSwitch } = learning;

  return (
    <Dialog
      open={Boolean(pendingLanguage)}
      onOpenChange={(open) => { if (!open) cancelLanguageSwitch(); }}
      title={pendingLanguage ? t("settings.profile.switchLanguageConfirmTitle", { language: t(`languages.${pendingLanguage}`) }) : ""}
      description={
        pendingLanguage
          ? t("settings.profile.switchLanguageConfirmBody", {
              currentLanguage: t(`languages.${targetLanguage}`),
              language: t(`languages.${pendingLanguage}`),
            })
          : undefined
      }
      footer={
        <>
          <Button variant="quiet" onClick={cancelLanguageSwitch}>
            {t("settings.profile.switchLanguageConfirmCancel")}
          </Button>
          <Button onClick={confirmLanguageSwitch}>{t("settings.profile.switchLanguageConfirmYes")}</Button>
        </>
      }
    />
  );
}
