import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { PageState } from "../../components/patterns";
import { useRetryFocus } from "../../hooks/useRetryFocus";
import { serverText } from "../../lib/serverText";

/*
 * What a search shows besides a result, as the page's states on the reading
 * sheet (PageState on="panel"): waiting, one sentence when the word is not
 * found, or a message with Retry when the request failed. After a Retry,
 * focus goes to the result's title, or back to the message if it fails again.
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
    return <PageState kind="loading" on="panel" message={loadingText} className="mt-6" />;
  }
  // Not found is the answer to the search, announced like the waiting line.
  if (status === "notfound") {
    return (
      <div role="status" className="mt-6">
        <PageState kind="empty" on="panel" message={t("dictionary.notFound", { word: term })} />
      </div>
    );
  }
  // The server refused the request (for example a word that is too long):
  // its message, and no Retry, since the same request would be refused again.
  if (status === "rejected") {
    return <PageState kind="error" on="panel" message={serverText(message) || failedText} className="mt-6" />;
  }
  if (status === "failed") {
    return (
      <PageState
        kind="error"
        on="panel"
        message={failedText}
        messageRef={messageRef}
        onRetry={() => {
          markRetry();
          onRetry(term);
        }}
        className="mt-6"
      />
    );
  }
  return null;
}
