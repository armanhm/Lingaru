import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";
import TopicVideo from "../TopicVideo";

const VIDEO = {
  url: "http://testserver/media/lesson_videos/a.mp4",
  cover_url: "/media/lesson_videos/a.jpg",
  seconds: 55,
  width: 1920,
  height: 1080,
  transcript: ["Il pleuvait. Je lisais.", "Le téléphone a sonné."],
};
const PLAY = "Play the video: Le contraste, 0:55";

const show = (over) => {
  const { container } = render(<TopicVideo video={{ ...VIDEO, ...over }} title="Le contraste" />);
  return container.querySelector("video");
};

let play;
beforeEach(() => {
  play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await i18n.changeLanguage("en");
});

describe("TopicVideo", () => {
  it("before play shows the cover and the length, and loads nothing of the video", () => {
    const video = show();
    expect(video).toHaveAttribute("preload", "none");
    expect(video).toHaveAttribute("poster", "/media/lesson_videos/a.jpg");
    expect(video).not.toHaveAttribute("autoplay");
    expect(video).not.toHaveAttribute("controls");
    expect(play).not.toHaveBeenCalled();
    expect(screen.getByText("0:55")).toBeInTheDocument();
  });

  it("keeps its room from the start", () => {
    expect(show().parentElement.style.aspectRatio).toBe("1920 / 1080");
  });

  it("writes the length in minutes and seconds", () => {
    show({ seconds: 125 });
    expect(screen.getByText("2:05")).toBeInTheDocument();
  });

  it("plays when asked, with the browser's controls and the focus on the video", async () => {
    const video = show();
    await userEvent.click(screen.getByRole("button", { name: PLAY }));
    expect(play).toHaveBeenCalledTimes(1);
    expect(play.mock.contexts[0]).toBe(video);
    expect(video).toHaveAttribute("src", VIDEO.url);
    expect(video).toHaveAttribute("controls");
    expect(video).toHaveAccessibleName("Le contraste");
    expect(video).toHaveFocus();
    expect(screen.queryByRole("button", { name: PLAY })).not.toBeInTheDocument();
    expect(screen.queryByText("0:55")).not.toBeInTheDocument();
  });

  it("plays from the keyboard too", async () => {
    const video = show();
    await userEvent.tab();
    expect(screen.getByRole("button", { name: PLAY })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(play).toHaveBeenCalledTimes(1);
    expect(video).toHaveFocus();
  });

  it("keeps the French signs of what is said with their word", () => {
    show({ transcript: ["Tu viens ?"] });
    expect(screen.getByText("Tu viens ?").textContent).toBe("Tu viens\u00a0?");
  });

  it("opens and closes what is said, in French, one line per caption", async () => {
    show();
    const button = screen.getByRole("button", { name: en.grammar.topic.video.transcript });
    const text = document.getElementById(button.getAttribute("aria-controls"));
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(text).not.toBeVisible();
    await userEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(text).toBeVisible();
    expect(text).toHaveAttribute("lang", "fr");
    expect([...text.children].map((line) => line.textContent)).toEqual(VIDEO.transcript);
    await userEvent.click(button);
    expect(text).not.toBeVisible();
  });

  it("when the file cannot be played, says so calmly and opens what is said", async () => {
    const video = show();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    await userEvent.click(screen.getByRole("button", { name: PLAY }));
    fireEvent.error(video);
    expect(screen.getByRole("status")).toHaveTextContent(en.grammar.topic.video.failed);
    expect(screen.getByText(VIDEO.transcript[0])).toBeVisible();
    expect(video).not.toHaveAttribute("controls");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("a play that the browser refuses is not a failure: its controls are there", async () => {
    play.mockRejectedValue(new DOMException("no", "NotAllowedError"));
    const video = show();
    await userEvent.click(screen.getByRole("button", { name: PLAY }));
    expect(video).toHaveAttribute("controls");
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("speaks French to a learner whose app is in French", async () => {
    await i18n.changeLanguage("fr");
    show();
    expect(screen.getByRole("button", { name: "Lancer la vidéo : Le contraste, 0:55" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: fr.grammar.topic.video.transcript })).toBeInTheDocument();
  });
});
