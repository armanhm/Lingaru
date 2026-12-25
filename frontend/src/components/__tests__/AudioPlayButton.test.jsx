import { describe, it, expect, vi, beforeEach } from "vitest";
import { useLayoutEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import userEvent from "@testing-library/user-event";
import { render, screen, waitFor } from "@testing-library/react";
import AudioPlayButton from "../AudioPlayButton";
import { splitForTts } from "../../lib/splitForTts";
import { generateTTS } from "../../api/media";

vi.mock("../../api/media", () => ({ generateTTS: vi.fn() }));

const played = [];
class FakeAudio {
  constructor(url) {
    this.url = url;
    this.handlers = {};
    this.currentTime = 0;
  }
  addEventListener(name, fn) {
    this.handlers[name] = fn;
  }
  pause() {}
  play() {
    played.push(this);
    return Promise.resolve();
  }
}

beforeEach(() => {
  played.length = 0;
  generateTTS.mockReset();
  generateTTS.mockImplementation((text) => Promise.resolve({ data: { audio_url: `http://x/${text.length}.mp3` } }));
  vi.stubGlobal("Audio", FakeAudio);
});

describe("splitForTts", () => {
  it("keeps short text whole and cuts long text at sentence ends, at most 1000 characters each", () => {
    expect(splitForTts("Bonjour.")).toEqual(["Bonjour."]);
    const long = Array.from({ length: 40 }, (_, i) => `Phrase numéro ${i} du journal de ce matin.`).join(" ");
    const chunks = splitForTts(long);
    expect(chunks.length).toBeGreaterThan(1);
    chunks.forEach((c) => {
      expect(c.length).toBeLessThanOrEqual(1000);
      expect(c.endsWith(".")).toBe(true);
    });
    expect(chunks.join(" ")).toBe(long);
  });
});

describe("AudioPlayButton", () => {
  it("names the button with the label prop and never puts the text in the name or a title", () => {
    const text = "Un long article ".repeat(40);
    render(<AudioPlayButton text={text} label="Listen to the article" />);
    const button = screen.getByRole("button", { name: "Listen to the article" });
    expect(button).not.toHaveAttribute("title");
  });

  it("with showLabel, shows its name beside the icon, and Stop while it plays", async () => {
    const user = userEvent.setup();
    render(<AudioPlayButton text="Un texte." label="Listen to the article" showLabel />);
    const button = screen.getByRole("button", { name: "Listen to the article" });
    expect(button).toHaveTextContent("Listen to the article");
    expect(button).toHaveClass("rounded-full", "min-h-11");
    await user.click(button);
    await waitFor(() => expect(button).toHaveAccessibleName("Stop audio"));
    expect(button).toHaveTextContent("Stop audio");
  });

  it("shortens a long text in the default name", () => {
    render(<AudioPlayButton text={"mot ".repeat(100)} />);
    const name = screen.getByRole("button").getAttribute("aria-label");
    expect(name.length).toBeLessThan(80);
  });

  it("plays a long text as several requests, one after another", async () => {
    const user = userEvent.setup();
    const long = Array.from({ length: 40 }, (_, i) => `Phrase numéro ${i} du journal de ce matin.`).join(" ");
    const parts = splitForTts(long).length;
    render(<AudioPlayButton text={long} label="Listen" />);
    await user.click(screen.getByRole("button"));
    await waitFor(() => expect(played).toHaveLength(1));
    expect(generateTTS).toHaveBeenCalledTimes(1);
    played[0].handlers.ended();
    await waitFor(() => expect(played).toHaveLength(2));
    expect(generateTTS).toHaveBeenCalledTimes(2);
    expect(parts).toBeGreaterThan(1);
  });

  it("stops the chunks still to come when Stop is pressed", async () => {
    const user = userEvent.setup();
    const long = Array.from({ length: 40 }, (_, i) => `Phrase numéro ${i} du journal de ce matin.`).join(" ");
    render(<AudioPlayButton text={long} label="Listen" />);
    await user.click(screen.getByRole("button"));
    await waitFor(() => expect(played).toHaveLength(1));
    await user.click(await screen.findByRole("button", { name: "Stop audio" }));
    played[0].handlers.ended();
    await new Promise((r) => setTimeout(r, 20));
    expect(played).toHaveLength(1);
    expect(generateTTS).toHaveBeenCalledTimes(1);
  });

  it("stops fetching and playing further chunks when it unmounts", async () => {
    const user = userEvent.setup();
    const long = Array.from({ length: 40 }, (_, i) => `Phrase numéro ${i} du journal de ce matin.`).join(" ");
    const { unmount } = render(<AudioPlayButton text={long} label="Listen" />);
    await user.click(screen.getByRole("button"));
    await waitFor(() => expect(played).toHaveLength(1));
    unmount();
    played[0].handlers.ended();
    await new Promise((r) => setTimeout(r, 20));
    expect(played).toHaveLength(1);
    expect(generateTTS).toHaveBeenCalledTimes(1);
  });

  it("goes back to Play when the text changes while it plays", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<AudioPlayButton text="Un texte." label="Listen" />);
    await user.click(screen.getByRole("button", { name: "Listen" }));
    await screen.findByRole("button", { name: "Stop audio" });
    rerender(<AudioPlayButton text="Un autre texte." label="Listen" />);
    expect(screen.getByRole("button", { name: "Listen" })).toBeInTheDocument();
  });

  // The old text's audio answers after the new text is on screen but before
  // React's passive effects run. No act() here: it would run them at once.
  it("does not stick on Stop audio when the old text's audio lands as the text changes", async () => {
    let arrive;
    generateTTS.mockImplementationOnce(() => new Promise((resolve) => (arrive = resolve)));
    function Landing({ text }) {
      useLayoutEffect(() => {
        if (text === "Deux.") arrive({ data: { audio_url: "http://x/un.mp3" } });
      }, [text]);
      return null;
    }
    let change;
    function Page() {
      const [text, setText] = useState("Un.");
      change = setText;
      return (
        <>
          <AudioPlayButton text={text} label="Listen" />
          <Landing text={text} />
        </>
      );
    }
    const host = document.body.appendChild(document.createElement("div"));
    const wasActing = globalThis.IS_REACT_ACT_ENVIRONMENT;
    globalThis.IS_REACT_ACT_ENVIRONMENT = false;
    const root = createRoot(host);
    try {
      root.render(<Page />);
      const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
      await settle();
      host.querySelector("button").click();
      await settle();
      change("Deux.");
      await settle();
      expect(host.querySelector("button").getAttribute("aria-label")).toBe("Listen");
      expect(played).toHaveLength(0);
    } finally {
      root.unmount();
      host.remove();
      globalThis.IS_REACT_ACT_ENVIRONMENT = wasActing;
    }
  });
});
