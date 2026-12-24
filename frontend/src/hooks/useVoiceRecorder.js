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
 * type is the format actually recorded.
 * Leaving the page turns the microphone off: a recorder that is recording
 * is stopped without resolving anything, and a permission that is granted
 * after the page left starts nothing (its stream's tracks are stopped).
 */
export default function useVoiceRecorder() {
  const [isRecording, setIsRecording] = useState(false);
  const mediaRecorderRef = useRef(null);
  const chunksRef = useRef([]);
  const mimeTypeRef = useRef("");
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const recorder = mediaRecorderRef.current;
      mediaRecorderRef.current = null;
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
        mediaRecorderRef.current = recorder;
        mimeTypeRef.current = mimeType;
        chunksRef.current = [];

        recorder.ondataavailable = (e) => {
          if (e.data.size > 0) chunksRef.current.push(e.data);
        };

        recorder.start();
        setIsRecording(true);
      } catch (err) {
        mediaRecorderRef.current = null;
        stopTracks(stream);
        throw err;
      }
    } catch (err) {
      console.error("Could not start recording:", err);
      throw err;
    }
  }, []);

  const stopRecording = useCallback(() => {
    return new Promise((resolve) => {
      const mediaRecorder = mediaRecorderRef.current;
      if (!mediaRecorder) {
        resolve(null);
        return;
      }

      const finish = () => {
        const type =
          mediaRecorder.mimeType || mimeTypeRef.current || chunksRef.current[0]?.type || "";
        const blob = new Blob(chunksRef.current, { type });
        // Stop all tracks to release the microphone
        stopTracks(mediaRecorder.stream);
        if (mediaRecorderRef.current === mediaRecorder) mediaRecorderRef.current = null;
        setIsRecording(false);
        resolve(blob);
      };

      // It can stop by itself (the microphone unplugged, say).
      if (mediaRecorder.state === "inactive") {
        finish();
        return;
      }
      mediaRecorder.onstop = finish;
      mediaRecorder.stop();
    });
  }, []);

  return { isRecording, startRecording, stopRecording };
}
