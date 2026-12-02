import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui";
import { useRetryFocus } from "../../hooks/useRetryFocus";

/*
 * What a search shows besides a result: waiting, one sentence when the word
 * is not found, or a message with Retry when the request failed. After a
 * Retry, focus goes to the result's title, or back to the message if it fails again.
 */
export function LookupStatus({ status, term, message, loadingText, failedText, onRetry, titleRef }) {
  const { t } = useTranslation();
  const messageRef = useRef(null);
  // After Retry, focus goes to the result's title (success) or the message.
  const markRetry = useRetryFocus({
    failed: status === "failed",
    ready: status === "done",
    titleRef,
    messageRef,
  });

  if (status === "loading") {
    return (
      <p role="status" className="m-0 mt-6 text-fg-2">
        {loadingText}
      </p>
    );
  }
  if (status === "notfound") {
    return (
      <p role="status" className="m-0 mt-6 text-fg">
        {t("dictionary.notFound", { word: term })}
      </p>
    );
  }
  // The server refused the request (for example a word that is too long):
  // its message, and no Retry, since the same request would be refused again.
  if (status === "rejected") {
    return (
      <p role="alert" className="m-0 mt-6 text-fg">
        {message || failedText}
      </p>
    );
  }
  if (status === "failed") {
    return (
      <div className="mt-6">
        <p ref={messageRef} tabIndex={-1} role="alert" className="m-0 mb-4 text-fg focus:outline-hidden">
          {failedText}
        </p>
        <Button
          variant="secondary"
          onClick={() => {
            markRetry();
            onRetry(term);
          }}
        >
          {t("common.retry")}
        </Button>
      </div>
    );
  }
  return null;
}
