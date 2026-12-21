import { describe, it, expect, vi, beforeEach } from "vitest";
import { createRef } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import en from "../../../locales/en.json";
import fr from "../../../locales/fr.json";
import { PageState } from "..";

beforeEach(async () => {
  await i18n.changeLanguage("en");
});

describe("PageState: loading", () => {
  it("is a quiet line announced as a status, on-sky fg on the sky", () => {
    render(<PageState kind="loading" />);
    const line = screen.getByRole("status");
    expect(line).toHaveTextContent(en.common.loading);
    expect(line).toHaveClass("text-fg");
    expect(line).not.toHaveClass("text-fg-2", "glass");
    expect(line.tagName).toBe("P");
  });

  it("names what loads, and is muted inside a panel", () => {
    render(<PageState kind="loading" on="panel" message="Loading the article…" />);
    const line = screen.getByRole("status");
    expect(line).toHaveTextContent("Loading the article…");
    expect(line).toHaveClass("text-fg-2");
  });
});

describe("PageState: empty", () => {
  it("is one plain line with an optional action, on its own glass on the sky", () => {
    render(<PageState kind="empty" message="Nothing here yet." action={<a href="/news">Browse the news</a>} />);
    const line = screen.getByText("Nothing here yet.");
    expect(line).toHaveClass("text-fg");
    expect(line).not.toHaveAttribute("role");
    expect(line.parentElement).toHaveClass("glass", "rounded-panel");
    expect(screen.getByRole("link", { name: "Browse the news" })).toBeInTheDocument();
  });

  it("adds no box inside a panel, and no action when none is given", () => {
    const { container } = render(<PageState kind="empty" on="panel" message="No notes yet." />);
    expect(screen.getByText("No notes yet.").parentElement).not.toHaveClass("glass");
    expect(container.querySelectorAll("a, button")).toHaveLength(0);
  });
});

describe("PageState: error", () => {
  it("is one line in the error colour, an alert, with Retry when the page can retry", async () => {
    const onRetry = vi.fn();
    render(<PageState kind="error" message="We could not load the topics." onRetry={onRetry} />);
    const line = screen.getByRole("alert");
    expect(line).toHaveTextContent("We could not load the topics.");
    expect(line).toHaveClass("text-err");
    // On the sky it stands on its own glass: err is gated on glass, not on the sky.
    expect(line.parentElement).toHaveClass("glass");
    await userEvent.click(screen.getByRole("button", { name: en.common.retry }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("shows no Retry when the page cannot retry; inside a panel it adds no box", () => {
    render(<PageState kind="error" on="panel" message="Your cards could not load." />);
    expect(screen.getByRole("alert").parentElement).not.toHaveClass("glass");
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("gives its line to useRetryFocus (focusable from code only) and an id to name a card", () => {
    const ref = createRef();
    render(<PageState kind="error" message="Oops." messageRef={ref} id="state-line" onRetry={() => {}} />);
    expect(ref.current).toBe(screen.getByRole("alert"));
    expect(ref.current).toHaveAttribute("tabindex", "-1");
    expect(ref.current).toHaveAttribute("id", "state-line");
  });

  it("speaks French with the same words as the rest of the app", async () => {
    await i18n.changeLanguage("fr");
    render(
      <>
        <PageState kind="loading" />
        <PageState kind="error" message="Impossible." onRetry={() => {}} />
      </>,
    );
    expect(screen.getByRole("status")).toHaveTextContent(fr.common.loading);
    expect(screen.getByRole("button", { name: fr.common.retry })).toBeInTheDocument();
  });
});
