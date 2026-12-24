import { describe, it, expect, vi, beforeEach } from "vitest";
import userEvent from "@testing-library/user-event";
import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import AudioPlayButton from "../AudioPlayButton";
import { generateTTS } from "../../api/media";
import { ComingSoonBadge } from "../ui/ComingSoonBadge";
import { Example, Postcard, SheetSection } from "../ui";
import ReadingMarkdownImpl from "../ui/ReadingMarkdownImpl";
import { FrontPage } from "../news/FrontPage";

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
