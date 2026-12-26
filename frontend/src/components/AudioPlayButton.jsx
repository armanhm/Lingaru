import { useState, useRef, useCallback, useLayoutEffect } from "react";
import { useTranslation } from "react-i18next";
import { generateTTS } from "../api/media";
import { splitForTts } from "../lib/splitForTts";
import { PlayIcon, SpinnerIcon } from "./icons";
import { resolveMediaUrl } from "../lib/media";

// The accessible name: the caller's `label`, else the word or a short start of
// the text. Never the whole text (a long message would be read out as a name).
const NAME_MAX = 40;

// `lang` is the language of `text` ("fr" or "en"): it picks the voice.
//
// `showLabel` shows the name beside the icon, in a round pill (a reading
// tool, patterns/reading/ReadingTools.jsx); the name is then the visible text.
export default function AudioPlayButton({ text, lang, label: labelProp, size = "sm", tone = "default", showLabel = false }) {
  const { t } = useTranslation();
  const [state, setState] = useState("idle"); // idle | loading | playing
  const audioRef = useRef(null);
  const urlsRef = useRef([]);
  const runRef = useRef(0);

  // A new text or language: the button goes back to Play.
  const source = `${lang}\n${text}`;
  const [shownSource, setShownSource] = useState(source);
  if (shownSource !== source) {
    setShownSource(source);
    setState("idle");
  }

  // Reset cache whenever the text or its language changes. A layout effect: the
  // old run ends in the same commit, before its audio can land on the new text.
  useLayoutEffect(() => {
    runRef.current += 1;
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    urlsRef.current = [];
    // On unmount or a new text: end the run, so no chunk is fetched or played after.
    return () => {
      runRef.current += 1;
      audioRef.current?.pause();
    };
  }, [text, lang]);

  const handleClick = useCallback(async () => {
    if (state === "playing") {
      runRef.current += 1; // Stop also cancels the chunks still to come
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      }
      setState("idle");
      return;
    }

    if (state === "loading") return;

    const run = ++runRef.current;
    const chunks = splitForTts(text);
    const urlFor = async (i) => {
      if (!urlsRef.current[i]) {
        const res = await generateTTS(chunks[i], lang);
        // audio_url may be relative (/media/audio/...) or absolute
        const rawUrl = res.data.audio_url;
        urlsRef.current[i] = resolveMediaUrl(rawUrl);
      }
      return urlsRef.current[i];
    };
    try {
      setState("loading");
      for (let i = 0; i < chunks.length; i++) {
        const url = await urlFor(i);
        if (run !== runRef.current) return;
        const audio = new Audio(url);
        audioRef.current = audio;
        const finished = new Promise((resolve) => {
          audio.addEventListener("ended", resolve);
          audio.addEventListener("error", resolve);
        });
        await audio.play();
        if (run !== runRef.current) return;
        setState("playing");
        await finished;
        if (run !== runRef.current) return;
      }
      setState("idle");
    } catch {
      if (run === runRef.current) setState("idle");
    }
  }, [text, lang, state]);

  const sizeClasses =
    showLabel ? "min-h-11 gap-1.5 rounded-full border border-line pl-3 pr-4 text-small font-medium"
    : size === "xs" ? "p-1 rounded-sm"
    : size === "sm" ? "p-1.5 rounded-sm"
    : "p-2.5 rounded-sm";

  const iconSize = size === "xs" ? 14 : 20;

  // tone="on-dark" is for placement inside dark/gradient containers (user bubbles)
  const colorClasses = tone === "on-dark"
    ? (state === "playing"
        ? "text-white bg-white/30"
        : "text-white/80 hover:text-white hover:bg-white/15")
    : (state === "playing"
        ? "text-accent-strong bg-accent/15"
        : showLabel ? "text-accent-strong hover:border-accent" : "text-fg-2 hover:text-accent-strong");

  const short = text.length > NAME_MAX ? `${text.slice(0, NAME_MAX).trimEnd()}…` : text;
  const label = state === "playing" ? t("reading.stopAudio") : labelProp || t("reading.listen", { text: short });

  // The focus mark is an outline, not the kit ring: its gap is clear, whatever
  // the button lies on (a sheet, a card, a bubble).
  return (
    <button
      onClick={handleClick}
      disabled={state === "loading"}
      className={`sheet-hit inline-flex items-center justify-center transition-colors ${sizeClasses} ${colorClasses} disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent`}
      aria-label={label}
    >
      {state === "loading" ? (
        <SpinnerIcon size={iconSize} className="motion-safe:animate-spin" />
      ) : (
        <PlayIcon size={iconSize} />
      )}
      {showLabel && <span aria-hidden="true">{label}</span>}
    </button>
  );
}
