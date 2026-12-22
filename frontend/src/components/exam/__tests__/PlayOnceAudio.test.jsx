import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../../i18n";
import { PlayOnceAudio } from "../PlayOnceAudio";

const SRC = "http://testserver/media/audio/co-701.mp3";

// jsdom keeps no media timeline: stand in for the values a browser would give.
function media(audio, values) {
  for (const [key, value] of Object.entries(values)) {
    Object.defineProperty(audio, key, { configurable: true, writable: true, value });
  }
}

// Playback really begins: the element is no longer paused when `playing` comes.
function started(audio) {
  media(audio, { paused: false });
  fireEvent.playing(audio);
}

function setup(props = {}) {
  const onStarted = vi.fn();
  const onEnded = vi.fn();
  const view = render(<PlayOnceAudio src={SRC} onStarted={onStarted} onEnded={onEnded} {...props} />);
  const audio = view.container.querySelector("audio");
  const button = () => screen.getByRole("button", { name: "Écouter le document" });
  const pauseButton = () => screen.getByRole("button", { name: "Mettre l'écoute en pause" });
  const noPauseButton = () => expect(screen.queryByRole("button", { name: "Mettre l'écoute en pause" })).toBeNull();
  const resumeButton = () => screen.getByRole("button", { name: "Reprendre l'écoute" });
  const rerender = (next) =>
    view.rerender(<PlayOnceAudio src={SRC} onStarted={onStarted} onEnded={onEnded} {...props} {...next} />);
  return { onStarted, onEnded, audio, button, pauseButton, noPauseButton, resumeButton, ...view, rerender };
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

  it("starts ready with one listen, the hint, no pause and a progress bar without seeking", () => {
    const { audio, button, noPauseButton } = setup();
    expect(button()).not.toHaveAttribute("aria-disabled");
    expect(screen.getByText("1 écoute")).toBeInTheDocument();
    expect(screen.getByText(/Lis les questions et les réponses avant d'écouter/)).toBeInTheDocument();
    const bar = screen.getByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "0");
    // No native controls: nothing to pause or seek.
    expect(audio).not.toHaveAttribute("controls");
    noPauseButton();
    expect(screen.queryByRole("slider")).toBeNull();
  });

  it("plays once: playing, then listened, and the button stays off", async () => {
    const { audio, button, pauseButton, onStarted, onEnded } = setup();
    await userEvent.click(button());
    expect(play).toHaveBeenCalledTimes(1);
    expect(screen.getByText("En cours")).toBeInTheDocument();
    expect(button()).toHaveAttribute("aria-disabled", "true");
    // Shown while it plays: the word Pause, named for the recording.
    expect(pauseButton()).toHaveTextContent(/^Pause$/);
    started(audio);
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
    const { audio, button, noPauseButton } = setup();
    // A load error before any playback: the learner may try again.
    fireEvent.error(audio);
    expect(screen.getByText("Le son n'a pas pu se charger. Réessaie.")).toBeInTheDocument();
    expect(button()).not.toHaveAttribute("aria-disabled");
    noPauseButton();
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
    started(audio);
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

  it("treats a pause from outside the page as a pause: resumable, and the end still finishes it", async () => {
    const onProgress = vi.fn();
    const { audio, button, resumeButton, onEnded } = setup({ onProgress });
    await userEvent.click(button());
    started(audio);
    media(audio, { duration: 20, currentTime: 9, ended: false });
    // Headphones gone, a media key, a phone call: no click here.
    fireEvent.pause(audio);
    expect(screen.getByText("En pause")).toBeInTheDocument();
    expect(onProgress).toHaveBeenLastCalledWith(9);
    expect(onEnded).not.toHaveBeenCalled();
    await userEvent.click(resumeButton());
    expect(play).toHaveBeenCalledTimes(2);
    expect(audio.currentTime).toBe(9);
    // The natural end fires pause, then ended.
    media(audio, { currentTime: 20, ended: true });
    fireEvent.pause(audio);
    fireEvent.ended(audio);
    expect(screen.getByText("Écouté")).toBeInTheDocument();
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it("keeps the listen when something else pauses before the sound starts", async () => {
    let refuse;
    play.mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)));
    const { audio, button, onEnded } = setup();
    await userEvent.click(button());
    fireEvent.pause(audio);
    await act(async () => refuse(Object.assign(new Error("interrupted"), { name: "AbortError" })));
    expect(screen.getByText("1 écoute")).toBeInTheDocument();
    expect(button()).not.toHaveAttribute("aria-disabled");
    expect(onEnded).not.toHaveBeenCalled();
  });

  it("pauses on request without ending the listen, then resumes from the same point", async () => {
    const onProgress = vi.fn();
    const { audio, button, pauseButton, noPauseButton, resumeButton, onStarted, onEnded } = setup({ onProgress });
    await userEvent.click(button());
    started(audio);
    media(audio, { duration: 20, currentTime: 7 });
    fireEvent.timeUpdate(audio);
    expect(onProgress).toHaveBeenLastCalledWith(7);
    onProgress.mockClear();
    await userEvent.click(pauseButton());
    expect(pause).toHaveBeenCalledTimes(1);
    fireEvent.pause(audio);
    expect(onProgress).toHaveBeenCalledWith(7);
    expect(screen.getByText("En pause")).toBeInTheDocument();
    // Gone while paused; focus moves to the button that resumes it.
    noPauseButton();
    expect(resumeButton()).toHaveFocus();
    expect(onEnded).not.toHaveBeenCalled();
    await userEvent.click(resumeButton());
    started(audio);
    expect(play).toHaveBeenCalledTimes(2);
    expect(load).not.toHaveBeenCalled();
    expect(audio.currentTime).toBe(7);
    expect(onStarted).toHaveBeenCalledTimes(1);
    expect(screen.getByText("En cours")).toBeInTheDocument();
    expect(onEnded).not.toHaveBeenCalled();
  });

  it("leaves both buttons off and no sound to play once the recording has ended", async () => {
    const { container, audio, button, noPauseButton } = setup();
    await userEvent.click(button());
    started(audio);
    fireEvent.ended(audio);
    expect(button()).toHaveAttribute("aria-disabled", "true");
    noPauseButton();
    expect(screen.queryByRole("button", { name: "Reprendre l'écoute" })).toBeNull();
    // Nothing left in the page that a media key or a click could replay.
    expect(container.querySelector("audio")).toBeNull();
    await userEvent.click(button());
    expect(play).toHaveBeenCalledTimes(1);
  });

  it("ends the listen on an error while paused", async () => {
    const { audio, button, pauseButton, onEnded } = setup();
    await userEvent.click(button());
    started(audio);
    await userEvent.click(pauseButton());
    fireEvent.error(audio);
    expect(screen.getByText("Écouté")).toBeInTheDocument();
    expect(onEnded).toHaveBeenCalledTimes(1);
  });

  it("stays paused when the browser refuses to resume", async () => {
    const { audio, button, pauseButton, resumeButton, onEnded } = setup();
    await userEvent.click(button());
    started(audio);
    await userEvent.click(pauseButton());
    fireEvent.pause(audio);
    play.mockRejectedValueOnce(Object.assign(new Error("blocked"), { name: "NotAllowedError" }));
    await userEvent.click(resumeButton());
    expect(await screen.findByText("En pause")).toBeInTheDocument();
    expect(resumeButton()).not.toHaveAttribute("aria-disabled");
    expect(onEnded).not.toHaveBeenCalled();
  });

  it("keeps the listen when paused before the sound really starts", async () => {
    let refuse;
    play.mockReturnValueOnce(new Promise((_, reject) => (refuse = reject)));
    const { audio, button, pauseButton, onStarted, onEnded } = setup();
    await userEvent.click(button());
    await userEvent.click(pauseButton());
    fireEvent.pause(audio);
    await act(async () => refuse(Object.assign(new Error("interrupted"), { name: "AbortError" })));
    expect(screen.getByText("1 écoute")).toBeInTheDocument();
    expect(button()).not.toHaveAttribute("aria-disabled");
    expect(onStarted).not.toHaveBeenCalled();
    expect(onEnded).not.toHaveBeenCalled();
  });

  it("pauses when held, stays paused when released, and starts nothing while held", async () => {
    const { audio, button, noPauseButton, resumeButton, rerender, onEnded } = setup();
    await userEvent.click(button());
    started(audio);
    rerender({ hold: true });
    expect(pause).toHaveBeenCalledTimes(1);
    fireEvent.pause(audio);
    expect(screen.getByText("En pause")).toBeInTheDocument();
    noPauseButton();
    expect(resumeButton()).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(resumeButton());
    // A media key while held is stopped again.
    fireEvent.play(audio);
    expect(pause).toHaveBeenCalledTimes(2);
    fireEvent.pause(audio);
    rerender({ hold: false });
    expect(screen.getByText("En pause")).toBeInTheDocument();
    expect(play).toHaveBeenCalledTimes(1);
    expect(onEnded).not.toHaveBeenCalled();
  });

  it("shows the recording as running when it is resumed from outside the page", async () => {
    const { audio, button, pauseButton } = setup();
    await userEvent.click(button());
    started(audio);
    await userEvent.click(pauseButton());
    fireEvent.pause(audio);
    fireEvent.play(audio);
    expect(screen.getByText("En cours")).toBeInTheDocument();
    expect(pauseButton()).not.toHaveAttribute("aria-disabled");
  });

  it("comes back paused and resumes from the given point", async () => {
    const onProgress = vi.fn();
    const { audio, resumeButton, onStarted, onEnded } = setup({ played: true, resumeFrom: 12, onProgress });
    expect(screen.getByText("En pause")).toBeInTheDocument();
    media(audio, { duration: 48, currentTime: 0 });
    fireEvent.loadedMetadata(audio);
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "25");
    // Nothing before the resume may overwrite the saved position.
    fireEvent.timeUpdate(audio);
    expect(onProgress).not.toHaveBeenCalled();
    let from;
    play.mockImplementation(function () {
      from = this.currentTime;
      return Promise.resolve();
    });
    await userEvent.click(resumeButton());
    expect(from).toBe(12);
    started(audio);
    expect(onStarted).not.toHaveBeenCalled();
    fireEvent.ended(audio);
    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Écouté")).toBeInTheDocument();
  });

  it("does not replay a recording that comes back at its very end", () => {
    const { audio, onEnded } = setup({ played: true, resumeFrom: 48 });
    media(audio, { duration: 48 });
    fireEvent.loadedMetadata(audio);
    expect(screen.getByText("Écouté")).toBeInTheDocument();
    expect(onEnded).toHaveBeenCalledTimes(1);
    expect(play).not.toHaveBeenCalled();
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

  it("does not spend the listen when playing arrives after a pause before the start", async () => {
    const { audio, button, onStarted, onEnded } = setup();
    await userEvent.click(button());
    // Paused before the sound began; the browser's playing event still comes.
    fireEvent.pause(audio);
    media(audio, { paused: true });
    fireEvent.playing(audio);
    expect(onStarted).not.toHaveBeenCalled();
    expect(screen.getByText("1 écoute")).toBeInTheDocument();
    expect(button()).not.toHaveAttribute("aria-disabled");
    // The next real start still spends it, once.
    await userEvent.click(button());
    started(audio);
    expect(onStarted).toHaveBeenCalledTimes(1);
    expect(onEnded).not.toHaveBeenCalled();
  });

  it("stops the sound when it leaves", async () => {
    const { button, unmount } = setup();
    await userEvent.click(button());
    unmount();
    expect(pause).toHaveBeenCalled();
  });
});
