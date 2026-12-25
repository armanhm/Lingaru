import { Component } from "react";
import * as Sentry from "@sentry/react";
import { useTranslation } from "react-i18next";
import { Button } from "./ui";

/*
 * Catches a page that fails to render or to load (a chunk gone after a
 * deploy, a dropped connection) so the shell stays and the learner can
 * reload. It clears itself when the route changes (`resetKey`). A smaller
 * part of a page gives its own `fallback` (blocks/CardBoundary.jsx).
 */

function PageError() {
  const { t } = useTranslation();
  return (
    <div role="alert" className="mx-auto max-w-md py-16 text-center">
      <p className="m-0 mb-4 text-body text-fg">{t("common.pageError")}</p>
      <Button variant="secondary" onClick={() => window.location.reload()}>
        {t("common.reload")}
      </Button>
    </div>
  );
}

export default class PageErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error, info) {
    // React 19 only logs caught errors; send them on. A no-op when Sentry has no client.
    if (!Sentry.getClient()) return;
    Sentry.captureException(error, { extra: { componentStack: info?.componentStack } });
  }

  componentDidUpdate(prev) {
    if (this.state.failed && prev.resetKey !== this.props.resetKey) {
      this.setState({ failed: false });
    }
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return this.props.fallback ?? <PageError />;
  }
}
