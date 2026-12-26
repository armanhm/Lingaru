import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";

vi.mock("../../api/content", () => ({ submitLessonVideo: vi.fn() }));
vi.mock("../../api/media", () => ({ generateTTS: vi.fn() }));
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => ({ showToast: vi.fn() }) }));

import VideoSection from "../VideoSection";

const video = (over) => ({
  youtube_id: "abcdefghijk",
  title: "",
  status: "failed",
  error_message: "",
  transcript_fr: "",
  transcript_en: "",
  vocabulary: [],
  expressions: [],
  ...over,
});

const show = (v, props = {}) =>
  render(
    <MemoryRouter>
      <VideoSection video={v} lessonId={1} isStaff={false} lessonQuestionCount={0} {...props} />
    </MemoryRouter>,
  );

afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("VideoSection failure text", () => {
  it("shows translated text for a stored reason code, not the code", () => {
    show(video({ error_message: "no_captions" }));
    expect(screen.getByRole("alert")).toHaveTextContent(en.lesson.video.errors.no_captions);
    expect(screen.queryByText("no_captions")).toBeNull();
  });

  it("shows the French text in French", async () => {
    await i18n.changeLanguage("fr");
    show(video({ error_message: "captions_disabled" }));
    expect(screen.getByRole("alert")).toHaveTextContent(fr.lesson.video.errors.captions_disabled);
  });

  it("keeps an old free-text message as it was", () => {
    show(video({ error_message: "No French transcript available for this video." }));
    expect(screen.getByRole("alert")).toHaveTextContent("No French transcript available for this video.");
    expect(screen.queryByText(en.lesson.video.why)).toBeNull();
  });

  it("shows the YouTube block help for fetch_failed and for the old text", () => {
    const first = show(video({ error_message: "fetch_failed" }));
    expect(screen.getByText(en.lesson.video.why)).toBeInTheDocument();
    first.unmount();
    show(video({ error_message: "YouTube refused the request, likely datacenter IP block" }));
    expect(screen.getByText(en.lesson.video.why)).toBeInTheDocument();
  });

  it("has a French and an English text for every code", () => {
    expect(Object.keys(fr.lesson.video.errors)).toEqual(Object.keys(en.lesson.video.errors));
  });
});

describe("VideoSection words", () => {
  it.each([[false, "en"], [true, "fr"]])("marks the translations (learns English: %s) as %s", (learnsEnglish, lang) => {
    const vocabulary = [{ id: 1, french: "la gare", english: "the station" }];
    const expressions = [{ id: 1, expression_fr: "à demain", expression_en: "see you" }];
    show(video({ status: "ready", vocabulary, expressions }), { learnsEnglish });
    for (const text of lang === "en" ? ["the station", "see you"] : ["la gare", "à demain"]) {
      expect(screen.getByText(text)).toHaveAttribute("lang", lang);
    }
  });
});

describe("VideoSection transcript", () => {
  const ready = { status: "ready" };

  it("shows an English-only transcript, as the English tab", () => {
    show(video({ ...ready, transcript_en: "Hello there" }), { learnsEnglish: true });
    expect(screen.getByText("Hello there")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: en.lesson.video.french })).toBeNull();
  });

  it("opens on the language being learned", () => {
    const both = video({ ...ready, transcript_fr: "Bonjour", transcript_en: "Hello" });
    const a = show(both, { learnsEnglish: true });
    expect(screen.getByText("Hello")).toBeInTheDocument();
    a.unmount();
    show(both, { learnsEnglish: false });
    expect(screen.getByText("Bonjour")).toBeInTheDocument();
  });
});
