import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import ReactMarkdown from "react-markdown";
import en from "../../../../locales/en.json";

import { Bubble, ChatSideList, ChatThread, Composer, Correction } from "..";

// Text straight on the sky may only use the on-sky roles (fg, link-sky).
const MUTED = /\btext-fg-[23]\b|\btext-accent/;

describe("Bubble", () => {
  it("me right and tinted, tutor left in glass, markdown still renders", () => {
    render(
      <>
        <Bubble from="me" label="You">
          Je vais au marché.
        </Bubble>
        <Bubble from="tutor" label="Claire">
          <ReactMarkdown>{"Très **bien**, et *ensuite* ?"}</ReactMarkdown>
        </Bubble>
      </>,
    );
    const mine = screen.getByText("Je vais au marché.").closest("[data-bubble]");
    const theirs = screen.getByText("bien").closest("[data-bubble]");

    // The learner on the right, accent-tinted, the tail at the bottom right.
    expect(mine).toHaveAttribute("data-bubble", "me");
    expect(mine.closest("[data-bubble-row]")).toHaveClass("justify-end");
    expect(mine).toHaveClass("glass-bubble", "rounded-br-md");
    expect(mine).not.toHaveClass("glass");
    expect(mine).not.toHaveClass("rounded-bl-md");

    // The tutor on the left, plain glass, the tail at the bottom left.
    expect(theirs).toHaveAttribute("data-bubble", "tutor");
    expect(theirs.closest("[data-bubble-row]")).toHaveClass("justify-start");
    expect(theirs).toHaveClass("glass", "rounded-bl-md");
    expect(theirs).not.toHaveClass("glass-bubble");

    // Markdown keeps rendering inside the tutor's bubble.
    expect(within(theirs).getByText("bien").tagName).toBe("STRONG");
    expect(within(theirs).getByText("ensuite").tagName).toBe("EM");
  });

  it("names the speaker above the bubble in on-sky text, and keeps an action and a footer", () => {
    render(
      <Bubble
        from="tutor"
        label="Claire"
        action={<button type="button">Listen</button>}
        footer={<p>Saved to memory</p>}
      >
        Bonjour !
      </Bubble>,
    );
    const name = screen.getByText("Claire");
    expect(name).toHaveClass("text-fg");
    expect(name.className).not.toMatch(MUTED);
    const box = screen.getByText("Bonjour !").closest("[data-bubble]");
    // The action sits in the bubble's corner and shows to the keyboard too.
    const action = screen.getByRole("button", { name: "Listen" }).parentElement;
    expect(box).toContainElement(action);
    expect(action).toHaveClass("group-hover/bubble:opacity-100", "focus-within:opacity-100");
    // The footer sits under the bubble, not in it.
    expect(box).not.toContainElement(screen.getByText("Saved to memory"));
  });
});

describe("Correction", () => {
  it("renders wrong, right and why", () => {
    render(<Correction wrong="je achète" right="j'achète" why="Before a vowel, je becomes j'." />);
    const wrong = screen.getByText("je achète");
    const right = screen.getByText("j'achète");
    expect(wrong.closest("del")).not.toBeNull();
    expect(wrong.closest("del")).toHaveClass("line-through", "text-err");
    expect(right.closest("ins")).not.toBeNull();
    expect(right.closest("ins")).toHaveClass("text-ok", "no-underline");
    expect(screen.getByText("Before a vowel, je becomes j'.")).toBeInTheDocument();
    // Its own sheet-filled inset keeps err and ok readable on the learner's tint.
    expect(wrong.closest("del").parentElement.parentElement).toHaveClass("bg-(--sheet-fill)");
    // A screen reader hears which is which, not only the colours.
    expect(screen.getByText(en.chat.correction.wrong)).toHaveClass("sr-only");
    expect(screen.getByText(en.chat.correction.right)).toHaveClass("sr-only");
  });

  it("leaves the why out when there is none", () => {
    const { container } = render(<Correction wrong="beau" right="belle" />);
    expect(container.querySelectorAll("p")).toHaveLength(1);
  });

  it("Correction offers Not a mistake only when the page passes onDismiss", async () => {
    const onDismiss = vi.fn();
    const { rerender } = render(<Correction wrong="je achète" right="j'achète" why="Elision." />);
    expect(screen.queryByRole("button")).toBeNull();
    rerender(<Correction wrong="je achète" right="j'achète" why="Elision." onDismiss={onDismiss} />);
    await userEvent.click(screen.getByRole("button", { name: en.chat.correction.notAMistake }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
    rerender(<Correction wrong="je achète" right="j'achète" onDismiss={onDismiss} dismissing />);
    // While it runs the button says so and ignores a press, but keeps the focus
    // (a disabled button would drop it to the page).
    const button = screen.getByRole("button", { name: en.chat.correction.notAMistake });
    expect(button).toHaveAttribute("aria-disabled", "true");
    expect(button).not.toBeDisabled();
    await userEvent.click(button);
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});

function ControlledComposer({ onSend, onKeyDown, voice, disabled, canSend }) {
  const [value, setValue] = useState("");
  return (
    <Composer
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onSend={() => onSend(value)}
      onKeyDown={onKeyDown}
      voice={voice}
      disabled={disabled}
      canSend={canSend}
      label="Your message"
      sendLabel="Send"
    />
  );
}

describe("Composer", () => {
  it("sends on Enter, keeps Shift+Enter for a new line, and sits above the menu", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();
    const { container } = render(<ControlledComposer onSend={onSend} />);
    const field = screen.getByRole("textbox", { name: "Your message" });

    await user.type(field, "Salut{Shift>}{Enter}{/Shift}toi");
    expect(onSend).not.toHaveBeenCalled();
    expect(field).toHaveValue("Salut\ntoi");

    await user.type(field, "{Enter}");
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledWith("Salut\ntoi");

    await user.click(screen.getByRole("button", { name: "Send" }));
    expect(onSend).toHaveBeenCalledTimes(2);

    // It floats: sticky at the bottom of the thread, whose region ends above
    // the glass menu (the Layout's --menu-clearance, see the Assistant test).
    const composer = container.firstElementChild;
    expect(composer).toHaveClass("sticky", "bottom-3");
    expect(composer.querySelector(".glass")).toContainElement(field);
  });

  it("lets the page take a key first: a prevented Enter does not send", async () => {
    const user = userEvent.setup();
    const onSend = vi.fn();
    const onKeyDown = (e) => {
      if (e.key === "Enter") e.preventDefault();
    };
    render(<ControlledComposer onSend={onSend} onKeyDown={onKeyDown} />);
    await user.type(screen.getByRole("textbox", { name: "Your message" }), "Salut{Enter}");
    expect(onSend).not.toHaveBeenCalled();
  });

  it("does not send while disabled or with nothing to send", async () => {
    const onSend = vi.fn();
    const { rerender } = render(<ControlledComposer onSend={onSend} disabled />);
    expect(screen.getByRole("textbox", { name: "Your message" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    rerender(<ControlledComposer onSend={onSend} />);
    // Empty: Send waits for text.
    expect(screen.getByRole("button", { name: "Send" })).toBeDisabled();
    rerender(<ControlledComposer onSend={onSend} canSend />);
    expect(screen.getByRole("button", { name: "Send" })).toBeEnabled();
  });

  it("on a phone, the voice control replaces the field while recording", () => {
    const { rerender } = render(<ControlledComposer onSend={vi.fn()} />);
    const field = screen.getByRole("textbox", { name: "Your message" });
    expect(field.closest("[data-composer-field]")).not.toHaveClass("hidden");

    rerender(<ControlledComposer onSend={vi.fn()} voice={<p role="status">Recording</p>} />);
    const status = screen.getByRole("status");
    // Hidden on a phone, back from sm up; the control takes the field's place
    // there and sits under the field on wider screens.
    expect(field.closest("[data-composer-field]")).toHaveClass("hidden", "sm:block");
    const slot = status.closest("[data-composer-voice]");
    expect(slot.previousElementSibling).toBe(field.closest("[data-composer-field]"));
    expect(slot.closest(".glass")).toContainElement(field);
  });
});

describe("ChatSideList", () => {
  const items = [
    { id: 3, title: "Le week-end", active: true },
    { id: 2, title: "Au café", active: false },
  ];

  it("lists recent chats on wide screens, the open one marked", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const onNew = vi.fn();
    render(<ChatSideList label="Recent" items={items} onSelect={onSelect} onNew={onNew} newLabel="New chat" />);
    const nav = screen.getByRole("navigation", { name: "Recent" });
    // Wide screens only: a phone reaches the same list from the page bar.
    expect(nav).toHaveClass("hidden", "lg:flex", "glass");
    const open = within(nav).getByRole("button", { name: "Le week-end" });
    expect(open).toHaveAttribute("aria-current", "true");
    expect(within(nav).getByRole("button", { name: "Au café" })).not.toHaveAttribute("aria-current");

    await user.click(within(nav).getByRole("button", { name: "Au café" }));
    expect(onSelect).toHaveBeenCalledWith(2);
    await user.click(within(nav).getByRole("button", { name: "New chat" }));
    expect(onNew).toHaveBeenCalledTimes(1);
  });

  // The chosen one keeps its fill under the pointer, where it is right after
  // the click: only the others answer to a hover.
  it("the open chat has no hover fill, the others do", () => {
    render(<ChatSideList label="Recent" items={items} onSelect={vi.fn()} onNew={vi.fn()} newLabel="New chat" />);
    const open = screen.getByRole("button", { name: "Le week-end" });
    expect(open).toHaveClass("bg-(--item-chosen)", "font-semibold");
    expect(open.className).not.toContain("hover:");
    const other = screen.getByRole("button", { name: "Au café" });
    expect(other).toHaveClass("hover:bg-(--control-hover)");
    expect(other).not.toHaveClass("bg-(--item-chosen)");
  });

  it("shows New only when it has a name, never as a nameless icon", () => {
    render(<ChatSideList label="Recent" items={[{ id: 1, title: "Le week-end" }]} onSelect={vi.fn()} onNew={vi.fn()} />);
    const nav = screen.getByRole("navigation", { name: "Recent" });
    expect(within(nav).getAllByRole("button").map((b) => b.textContent)).toEqual(["Le week-end"]);
  });

  it("finds a chat by its title, and says when none has it", async () => {
    const user = userEvent.setup();
    render(<ChatSideList label="Recent" items={items} onSelect={vi.fn()} searchLabel="Search" noMatchLabel="None" />);
    await user.type(screen.getByRole("searchbox", { name: "Search" }), " CAFÉ ");
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Au café"]);
    await user.type(screen.getByRole("searchbox", { name: "Search" }), "x");
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("None");
  });

  it("shows a second line where a chat has one", () => {
    render(<ChatSideList label="Recent" items={[{ id: 1, title: "Séance", note: "2 mai" }]} onSelect={vi.fn()} />);
    expect(screen.getByRole("button", { name: "Séance 2 mai" })).toBeInTheDocument();
  });

  it("says so when there are no chats yet", () => {
    render(<ChatSideList label="Recent" items={[]} onSelect={vi.fn()} onNew={vi.fn()} newLabel="New chat" emptyLabel="No conversations yet" />);
    expect(screen.getByText("No conversations yet")).toBeInTheDocument();
  });
});

describe("ChatThread", () => {
  it("is a labelled log that scrolls on its own, the composer after the last message", () => {
    render(
      <ChatThread label="Conversation" composer={<div data-testid="composer" />}>
        <p>Bonjour</p>
      </ChatThread>,
    );
    const log = screen.getByRole("log", { name: "Conversation" });
    expect(log).toHaveTextContent("Bonjour");
    const region = log.closest("[data-chat-thread]");
    expect(region).toHaveClass("min-h-0", "flex-1", "overflow-y-auto");
    // The composer follows the log in the flow, so the last message scrolls
    // fully above it, and it is not part of the log a screen reader follows.
    const composer = screen.getByTestId("composer");
    expect(log).not.toContainElement(composer);
    expect(region).toContainElement(composer);
    expect(log.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
