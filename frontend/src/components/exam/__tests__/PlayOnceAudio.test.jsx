import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import { PlayOnceAudio } from "../PlayOnceAudio";

const SRC = "http://testserver/media/audio/co-701.mp3";

function setup(props = {}) {
  const onStarted = vi.fn();
  const onEnded = vi.fn();
  const view = render(<PlayOnceAudio src={SRC} onStarted={onStarted} onEnded={onEnded} {...props} />);
  const audio = view.container.querySelector("audio");
  const button = () => screen.getByRole("button", { name: "Écouter le document" });
  return { onStarted, onEnded, audio, button, ...view };
}

describe("PlayOnceAudio", () => {
  let play;
  let load;
  let pause;
  beforeEach(() => {
    i18n.changeLanguage("fr");
    // jsdom has no media playback: play resolves, load and pause do nothing.
    play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    load = vi.spyOn(HTMLMediaElement.prototype, "load").mockImplementation(() => {});
    pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
  });
  afterEach(() => {
    // Unmount (which pauses) while the media stand-ins are still in place.
    cleanup();
    i18n.changeLanguage("en");
    vi.restoreAllMocks();
  });

  it("starts ready with one listen, the hint and a progress bar without seeking", () => {
    const { audio, button } = setup();
    expect(button()).not.toHaveAttribute("aria-disabled");
    expect(screen.getByText("1 écoute")).toBeInTheDocument();
    expect(screen.getByText(/Lis les questions et les réponses avant d'écouter/)).toBeInTheDocument();
    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "0");
    // No native controls: nothing to pause or seek.
    expect(audio).not.toHaveAttribute("controls");
    expect(screen.queryByRole("slider")).toBeNull();
  });

  it("plays once: playing, then listened, and the button stays off", async () => {
    const { audio, button, onStarted, onEnded } = setup();
    await userEvent.click(button());
    expect(play).toHaveBeenCalledTimes(1);
    expect(screen.getByText("En cours")).toBeInTheDocument();
    expect(button()).toHaveAttribute("aria-disabled", "true");
    fireEvent.playing(audio);
    expect(onStarted).toHaveBeenCalledTimes(1);
    Object.defineProperty(audio, "duration", { configurable: true, value: 20 });
    Object.defineProperty(audio, "currentTime", { configurable: true, value: 5 });
    fireEvent.timeUpdate(audio);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "25");
    fireEvent.ended(audio);
    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Écouté")).toBeInTheDocument();
    expect(button()).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(button());
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("PlayOnceAudio allows a retry only before playback starts", async () => {
    const { audio, button } = setup();
    // A load error before any playback: the learner may try again.
    fireEvent.error(audio);
    expect(screen.getByText("Le son n'a pas pu se charger. Réessaie.")).toBeInTheDocument();
    expect(button()).not.toHaveAttribute("aria-disabled");
    await userEvent.click(button());
    expect(load).toHaveBeenCalledTimes(1);
    expect(play).toHaveBeenCalledTimes(1);
    expect(screen.getByText("En cours")).toBeInTheDocument();
    // An error after the play was asked but before it started: back to retry.
    fireEvent.error(audio);
    expect(button()).not.toHaveAttribute("aria-disabled");
    await userEvent.click(button());
    expect(play).toHaveBeenCalledTimes(2);
    // Once playback has started, an error ends the listen: no retry.
    fireEvent.playing(audio);
    fireEvent.error(audio);
    expect(screen.getByText("Écouté")).toBeInTheDocument();
    expect(button()).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(button());
    expect(play).toHaveBeenCalledTimes(2);
  });

  it("returns to retry when the browser refuses to start the sound", async () => {
    play.mockRejectedValueOnce(Object.assign(new Error("blocked"), { name: "NotAllowedError" }));
    const { button } = setup();
    await userEvent.click(button());
    expect(await screen.findByText("Le son n'a pas pu se charger. Réessaie.")).toBeInTheDocument();
    expect(button()).not.toHaveAttribute("aria-disabled");
  });

  it("counts a pause after the start as the end of the one listen", async () => {
    const { audio, button, onEnded } = setup();
    await userEvent.click(button());
    fireEvent.playing(audio);
    fireEvent.pause(audio);
    fireEvent.ended(audio);
    expect(screen.getByText("Écouté")).toBeInTheDocument();
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it("starts as listened when the play was already used", () => {
    const { button } = setup({ played: true });
    expect(screen.getByText("Écouté")).toBeInTheDocument();
    expect(button()).toHaveAttribute("aria-disabled", "true");
  });

  it("says the sound is unavailable for an empty src, counts no play and plays nothing", async () => {
    const { container, button, onStarted } = setup({ src: "" });
    expect(container.querySelector("audio")).toBeNull();
    expect(
      screen.getByText("Le son de ce document n'est pas disponible. Tu peux quand même répondre."),
    ).toBeInTheDocument();
    expect(button()).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(button());
    expect(play).not.toHaveBeenCalled();
    expect(onStarted).not.toHaveBeenCalled();
  });

  it("stops the sound when it leaves", async () => {
    const { button, unmount } = setup();
    await userEvent.click(button());
    unmount();
    expect(pause).toHaveBeenCalled();
  });
});
