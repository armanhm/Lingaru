import { useTranslation } from "react-i18next";
import PageErrorBoundary from "../PageErrorBoundary";

function CardError() {
  const { t } = useTranslation();
  return <p className="m-0 px-1 text-small text-fg-2">{t("common.cardError")}</p>;
}

/**
 * Around one card of a reply: a card that breaks says so in its place, and the rest stays.
 * `card` is what the card is drawn from. Another one in the same place (another
 * conversation) gets its own chance, so it must stay the same value from render to render.
 */
export default function CardBoundary({ card, children }) {
  return (
    <PageErrorBoundary resetKey={card} fallback={<CardError />}>
      {children}
    </PageErrorBoundary>
  );
}
