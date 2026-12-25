import { useTranslation } from "react-i18next";
import PageErrorBoundary from "../PageErrorBoundary";

function CardError() {
  const { t } = useTranslation();
  return <p className="m-0 px-1 text-small text-fg-2">{t("common.cardError")}</p>;
}

/** Around one card of a reply: a card that breaks says so in its place, and the rest stays. */
export default function CardBoundary({ children }) {
  return <PageErrorBoundary fallback={<CardError />}>{children}</PageErrorBoundary>;
}
