import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { Cover, CoverButton, CoverField, COVER_ERROR_ID } from "./Cover";

describe("Cover", () => {
  it("renders the title as the page's only level-1 heading, inside a main landmark", () => {
    render(<Cover tagline="Your language notebook.">body</Cover>);
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings).toHaveLength(1);
    expect(headings[0]).toHaveTextContent("Lingaru");
    expect(headings[0]).toHaveClass("font-editorial");
    expect(screen.getByRole("main")).toContainElement(headings[0]);
  });

  it("shows the tagline, the children and the footer on the label", () => {
    render(
      <Cover title="Cahier" tagline="Your language notebook." footer={<a href="/x">Other page</a>}>
        <p>Form here</p>
      </Cover>,
    );
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Cahier");
    expect(screen.getByText("Your language notebook.")).toBeInTheDocument();
    expect(screen.getByText("Form here")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Other page" })).toBeInTheDocument();
  });

  it("is a notebook lying on the app's canvas from md up, and the whole screen below", () => {
    const { container } = render(<Cover tagline="t">x</Cover>);
    const main = container.querySelector("main");
    const cover = container.querySelector("[data-cover]");
    expect(main).toContainElement(cover);
    expect(main).toHaveClass("min-h-dvh", "md:bg-canvas");
    expect(cover).toHaveClass("bg-(--cover)", "min-h-dvh", "md:max-w-[560px]", "md:rounded-[6px_14px_14px_6px]");
    expect(cover).toContainElement(container.querySelector("[data-cover-label]"));
  });

  it("announces each new error once and brings it to the first invalid field", () => {
    const { rerender } = render(
      <Cover tagline="t" error="Wrong" errorKey={1}>
        <CoverField id="a" label="A" />
        <CoverField id="b" label="B" invalid describedBy={COVER_ERROR_ID} />
      </Cover>,
    );
    const first = screen.getByRole("alert");
    expect(first).toHaveTextContent("Wrong");
    expect(screen.getByLabelText("B")).toHaveFocus();
    screen.getByLabelText("A").focus();
    rerender(
      <Cover tagline="t" error="Wrong" errorKey={2}>
        <CoverField id="a" label="A" />
        <CoverField id="b" label="B" invalid describedBy={COVER_ERROR_ID} />
      </Cover>,
    );
    expect(screen.getByRole("alert")).not.toBe(first);
    expect(screen.getByLabelText("B")).toHaveFocus();
  });

  it("scrolls the error into view when no field is to blame", () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    render(
      <Cover tagline="t" error="Server down" errorKey={1}>
        <CoverField id="a" label="A" />
      </Cover>,
    );
    expect(scroll).toHaveBeenCalled();
    delete Element.prototype.scrollIntoView;
  });

  it("names the page in the document title while it is shown", () => {
    document.title = "Lingaru";
    const { unmount } = render(<Cover tagline="t" documentTitle="Sign in · Lingaru">x</Cover>);
    expect(document.title).toBe("Sign in · Lingaru");
    unmount();
    expect(document.title).toBe("Lingaru");
  });
});

describe("CoverField", () => {
  it("ties its caption to the input with a real label", () => {
    render(<CoverField id="u" label="Username" autoComplete="username" />);
    const input = screen.getByLabelText("Username");
    expect(input.tagName).toBe("INPUT");
    expect(input).toHaveAttribute("id", "u");
    expect(input).toHaveAttribute("autocomplete", "username");
    expect(input).toHaveClass("font-editorial", "min-h-11");
    expect(input).not.toHaveAttribute("aria-invalid");
  });

  it("is invalid when `invalid` is set and described by the element `describedBy` names", () => {
    render(
      <>
        <p id="err">Wrong</p>
        <CoverField id="p" label="Password" type="password" invalid describedBy="err" />
        <CoverField id="q" label="Other" describedBy="err" />
      </>,
    );
    const input = screen.getByLabelText("Password");
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(input).toHaveAccessibleDescription("Wrong");
    expect(screen.getByLabelText("Other")).not.toHaveAttribute("aria-invalid");
  });
});

describe("CoverButton", () => {
  it("dims only its fill when disabled, so its text stays at full strength", () => {
    render(<CoverButton disabled>Logging in</CoverButton>);
    const button = screen.getByRole("button", { name: "Logging in" });
    expect(button).toHaveClass("disabled:bg-(--cover-accent-dim)");
    expect(button.className).not.toMatch(/opacity/);
  });
});
