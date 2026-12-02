import { describe, it, expect } from "vitest";
import { useRef, useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRetryFocus } from "./useRetryFocus";

function Harness() {
  const [state, setState] = useState("failed");
  const titleRef = useRef(null);
  const messageRef = useRef(null);
  const markRetry = useRetryFocus({ failed: state === "failed", ready: state === "ready", titleRef, messageRef });
  const controls = (
    <>
      <button onClick={() => setState("ready")}>Succeed</button>
      <button onClick={() => setState("failed")}>Fail</button>
    </>
  );
  if (state === "failed") {
    return (
      <div>
        {controls}
        <p ref={messageRef} tabIndex={-1}>Message</p>
        <button
          onClick={() => {
            markRetry();
            setState("loading");
          }}
        >
          Retry
        </button>
      </div>
    );
  }
  return (
    <div>
      {controls}
      <h1 ref={titleRef} tabIndex={-1}>{state === "ready" ? "Title" : "Loading"}</h1>
    </div>
  );
}

describe("useRetryFocus", () => {
  it("moves focus to the title when a Retry succeeds", async () => {
    render(<Harness />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));
    expect(document.body).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Succeed" }));
    expect(screen.getByRole("heading", { name: "Title" })).toHaveFocus();
  });

  it("moves focus back to the message when a Retry fails again", async () => {
    render(<Harness />);
    await userEvent.setup().click(screen.getByRole("button", { name: "Retry" }));
    fireEvent.click(screen.getByRole("button", { name: "Fail" }));
    expect(screen.getByText("Message")).toHaveFocus();
  });

  it("does nothing without a Retry", () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole("button", { name: "Succeed" }));
    expect(screen.getByRole("heading", { name: "Title" })).not.toHaveFocus();
  });
});
