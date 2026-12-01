import { useState, useRef, useCallback, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { generateTTS } from "../api/media";
import { PlayIcon, SpinnerIcon } from "./icons";

const API_BASE_URL = import.meta.env.VITE_API_URL || "/api";

export default function AudioPlayButton({ text, size = "sm", tone = "default" }) {
  const { t } = useTranslation();
  const [state, setState] = useState("idle"); // idle | loading | playing
  const audioRef = useRef(null);
  const cachedUrlRef = useRef(null);

  // Reset cache whenever the text changes
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    cachedUrlRef.current = null;
    setState("idle");
  }, [text]);

  const handleClick = useCallback(async () => {
    if (state === "playing") {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      }
      setState("idle");
      return;
    }

    if (state === "loading") return;

    try {
      setState("loading");

      let audioUrl = cachedUrlRef.current;
      if (!audioUrl) {
        const res = await generateTTS(text);
        // audio_url may be relative (/media/audio/...) or absolute
        const rawUrl = res.data.audio_url;
        audioUrl = rawUrl.startsWith("http")
          ? rawUrl
          : `${API_BASE_URL.replace(/\/api$/, "")}${rawUrl}`;
        cachedUrlRef.current = audioUrl;
      }

      const audio = new Audio(audioUrl);
      audioRef.current = audio;

      audio.addEventListener("ended", () => setState("idle"));
      audio.addEventListener("error", () => setState("idle"));

      await audio.play();
      setState("playing");
    } catch {
      setState("idle");
    }
  }, [text, state]);

  const sizeClasses =
    size === "xs" ? "p-1 rounded-sm"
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
        : "text-fg-2 hover:text-accent-strong");

  const label = state === "playing" ? t("reading.stopAudio") : t("reading.listen", { text });

  return (
    <button
      onClick={handleClick}
      disabled={state === "loading"}
      className={`sheet-hit inline-flex items-center justify-center transition-colors ${sizeClasses} ${colorClasses} disabled:opacity-60 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas`}
      title={label}
      aria-label={label}
    >
      {state === "loading" ? (
        <SpinnerIcon size={iconSize} className="motion-safe:animate-spin" />
      ) : (
        <PlayIcon size={iconSize} />
      )}
    </button>
  );
}
