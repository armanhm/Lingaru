import { useState, useRef, useCallback, useEffect } from "react";

// In order of preference. Safari records audio/mp4, not webm (before 18.4).
const MIME_TYPES = [
  "audio/webm;codecs=opus",
  "audio/webm",
  "audio/mp4",
  "audio/ogg;codecs=opus",
  "audio/ogg",
  "audio/aac",
];

// A recorder in the first format this browser records, or in its own default.
function createRecorder(stream) {
  const mimeType = MIME_TYPES.find((type) => MediaRecorder.isTypeSupported?.(type));
  const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
  return { recorder, mimeType };
}

const stopTracks = (stream) => stream?.getTracks?.().forEach((t) => t.stop());

/*
 * The microphone as a recorder: startRecording asks for it (rejecting when it
 * is refused) and starts; stopRecording resolves the recording as a Blob whose
 * type is the format actually recorded, or null when there is none to have
 * (nothing is recording, or a stop was already asked for).
 * A recorder can stop by itself (the microphone unplugged, say): with
 * onAutoStop the recording is handed to it then, otherwise the next
 * stopRecording resolves it.
 * Leaving the page turns the microphone off: a recorder that is recording
 * is stopped without resolving anything, and a permission that is granted
 * after the page left starts nothing (its stream's tracks are stopped).
 */
export default function useVoiceRecorder({ onAutoStop } = {}) {
  const [isRecording, setIsRecording] = useState(false);
  // The recording in hand: { recorder, done (its Blob), claimed }.
  const sessionRef = useRef(null);
  const mountedRef = useRef(true);
  const onAutoStopRef = useRef(onAutoStop);

  useEffect(() => {
    onAutoStopRef.current = onAutoStop;
  }, [onAutoStop]);

  const release = useCallback((session) => {
    if (sessionRef.current !== session) return;
    sessionRef.current = null;
    setIsRecording(false);
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const recorder = sessionRef.current?.recorder;
      sessionRef.current = null;
      if (!recorder) return;
      // Leaving: nothing is waiting for this recording any more.
      recorder.ondataavailable = null;
      recorder.onstop = null;
      if (recorder.state !== "inactive") recorder.stop();
      stopTracks(recorder.stream);
    };
  }, []);

  const startRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!mountedRef.current) {
        // The page left while the browser asked: start nothing.
        stopTracks(stream);
        return;
      }
      try {
        const { recorder, mimeType } = createRecorder(stream);
        const session = { recorder, claimed: false };
        const chunks = [];

        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunks.push(e.data);
        };
        session.done = new Promise((resolve) => {
          recorder.onstop = () => {
            const type = recorder.mimeType || mimeType || chunks[0]?.type || "";
            const blob = new Blob(chunks, { type });
            // Stop all tracks to release the microphone
            stopTracks(recorder.stream);
            resolve(blob);
            if (session.claimed) {
              release(session);
            } else if (onAutoStopRef.current) {
              session.claimed = true;
              release(session);
              onAutoStopRef.current(blob);
            }
          };
        });

        recorder.start();
        sessionRef.current = session;
        setIsRecording(true);
      } catch (err) {
        stopTracks(stream);
        throw err;
      }
    } catch (err) {
      console.error("Could not start recording:", err);
      throw err;
    }
  }, [release]);

  const stopRecording = useCallback(() => {
    const session = sessionRef.current;
    if (!session || session.claimed) return Promise.resolve(null);
    session.claimed = true;
    if (session.recorder.state !== "inactive") session.recorder.stop();
    return session.done.then((blob) => {
      release(session);
      return blob;
    });
  }, [release]);

  return { isRecording, startRecording, stopRecording };
}
