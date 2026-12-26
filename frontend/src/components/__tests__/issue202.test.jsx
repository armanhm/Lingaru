import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import userEvent from "@testing-library/user-event";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AudioPlayButton from "../AudioPlayButton";
import { generateTTS } from "../../api/media";
import { ComingSoonBadge } from "../ui/ComingSoonBadge";
import { Example, Postcard, SheetSection } from "../ui";
import ReadingMarkdownImpl from "../ui/ReadingMarkdownImpl";
import { FrontPage } from "../news/FrontPage";
import ConjugationTableBlock from "../blocks/ConjugationTableBlock";
import { AssistantMessage } from "../../pages/assistant/Message";
import { Bubble } from "../patterns/chat";

const css = readFileSync("src/index.css", "utf8");

vi.mock("../../api/media", () => ({ generateTTS: vi.fn() }));

beforeEach(() => {
  generateTTS.mockReset();
  generateTTS.mockResolvedValue({ data: { audio_url: "http://x/a.mp3" } });
  vi.stubGlobal(
    "Audio",
    class {
      addEventListener() {}
      pause() {}
      play() {
        return Promise.resolve();
      }
    },
  );
});

describe("AudioPlayButton language", () => {
  it("asks for speech in the text's language", async () => {
    render(<AudioPlayButton text="the house" lang="en" />);
    await userEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(generateTTS).toHaveBeenCalledWith("the house", "en"));
  });

  // A colour in the gap of the ring shows on every surface but its own.
  it("has a focus outline with a clear gap", () => {
    render(<AudioPlayButton text="six" lang="fr" />);
    expect(screen.getByRole("button")).toHaveClass("focus-visible:outline-2", "focus-visible:outline-offset-2");
    expect(screen.getByRole("button").className).not.toMatch(/ring-offset/);
  });

  it("asks again when only the language changes", async () => {
    const { rerender } = render(<AudioPlayButton text="six" lang="en" />);
    await userEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(generateTTS).toHaveBeenCalledTimes(1));
    rerender(<AudioPlayButton text="six" lang="fr" />);
    await userEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(generateTTS).toHaveBeenLastCalledWith("six", "fr"));
  });
});

describe("accessibility follow-ups", () => {
  it("gives an example's translation the other language", () => {
    render(<Example text="Il pleut." translation="It rains." lang="fr" />);
    expect(screen.getByText("It rains.")).toHaveAttribute("lang", "en");
  });

  it("makes what is under Coming soon inert", () => {
    render(
      <ComingSoonBadge available={false}>
        <button type="button">Open</button>
      </ComingSoonBadge>,
    );
    expect(screen.getByText("Open").parentElement).toHaveAttribute("inert");
  });

  it("describes a postcard's button with its title", () => {
    render(<Postcard title="flâner" back="x" />);
    expect(screen.getByRole("button")).toHaveAccessibleDescription("flâner");
  });

  it("says which news stories were read, in the link's name", () => {
    render(
      <MemoryRouter>
        <FrontPage date="2026-12-24" articles={[{ id: 1, title: "Neige", seen: true }, { id: 2, title: "Vent" }]} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "Neige (read)" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Vent" })).toBeInTheDocument();
    // The title in its language, the hidden word in the interface's.
    expect(screen.getByText("Neige")).toHaveAttribute("lang", "fr");
    expect(screen.getByText("(read)").closest('[lang="fr"]')).toBeNull();
  });
});

describe("kit SheetSection", () => {
  it("is a region named by its heading", () => {
    render(
      <SheetSection id="s" title="Examples">
        <p>x</p>
      </SheetSection>,
    );
    expect(screen.getByRole("region", { name: "Examples" })).toBeInTheDocument();
  });
});

describe("ReadingMarkdown", () => {
  it("keeps react-markdown's own props off the DOM and keeps the code style", () => {
    const { container } = render(<ReadingMarkdownImpl>{"Un texte.\n\n```js\nx\n```\n\n| a |\n|---|\n| b |"}</ReadingMarkdownImpl>);
    expect(container.querySelector("[node]")).toBeNull();
    expect(container.querySelector("code")).toHaveClass("language-js", "font-mono");
  });

  it("sets every Markdown heading at one styled level", () => {
    render(<ReadingMarkdownImpl>{"# Un\n\n## Deux\n\n###### Six"}</ReadingMarkdownImpl>);
    const headings = screen.getAllByRole("heading");
    expect(headings.map((h) => h.tagName)).toEqual(["H3", "H3", "H3"]);
    headings.forEach((h) => expect(h).toHaveClass("font-semibold"));
  });
});

// jsdom lays nothing out, so these hold the rules that narrow the 44 px area
// and the marks that put the two tight places under them.
describe("play button hit area where 44 px would lie over a neighbour", () => {
  const rule = (selector) => css.slice(css.indexOf(`${selector} {`)).split("}")[0];

  it("stays within its own row of a conjugation table", () => {
    render(<ConjugationTableBlock block={{ verb: "aller", tense: "present", rows: [{ pronoun: "je", form: "vais" }] }} />);
    expect(screen.getByRole("button").closest('[data-hit="row"]')).not.toBeNull();
    const row = rule('[data-hit="row"] .sheet-hit::after');
    expect(row).toContain("height: calc(100% + 6px)");
    expect(row).toContain("left: calc(50% + 3px)");
  });

  it("is marked by the bubble itself, so every chat page has it", () => {
    render(<Bubble from="tutor" action={<AudioPlayButton text="Bonjour." size="xs" />}>Bonjour.</Bubble>);
    expect(screen.getByRole("button").closest('[data-hit="bubble"]')).not.toBeNull();
  });

  it("only reaches down from the button under a chat bubble's text", () => {
    render(
      <MemoryRouter>
        <AssistantMessage msg={{ role: "assistant", content: "Bonjour." }} />
      </MemoryRouter>,
    );
    expect(screen.getByRole("button").closest('[data-hit="bubble"]')).not.toBeNull();
    const bubble = rule('[data-hit="bubble"] .sheet-hit::after');
    expect(bubble).toContain("top: -2px;");
    expect(bubble).toContain("height: calc(100% + 2px)");
    expect(rule('[data-bubble]:last-child [data-hit="bubble"] .sheet-hit::after')).toContain("height: calc(100% + 8px)");
  });
});
