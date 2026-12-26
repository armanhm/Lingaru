import { useEffect, useState } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";

/* The prompt the page was opened with, as { prompt, send }, read once. */
export default function useArrival() {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  // A prompt handed over on arrival, in router state (the learner's own words,
  // never in the address) or as `?prompt=`: it gets a chat of its own. One of
  // the app's links asks for it to be sent at once (`state.sendPrompt`); an
  // address opened from anywhere else only fills the field, so that no link
  // from outside speaks for the learner.
  const [arrival] = useState(() => {
    const fromState = typeof location.state?.prompt === "string" ? location.state.prompt : "";
    const prompt = fromState || searchParams.get("prompt") || "";
    return { prompt, send: Boolean(prompt.trim()) && location.state?.sendPrompt === true };
  });
  // It is read once: taken out of the address and the state, it is neither
  // filled in nor sent again by a reload or back/forward to this entry.
  useEffect(() => {
    if (!arrival.prompt) return;
    const rest = new URLSearchParams(location.search);
    rest.delete("prompt");
    const search = rest.toString();
    navigate(location.pathname + (search ? `?${search}` : ""), { replace: true, state: null });
    // Only on arrival: the prompt was copied into `arrival` above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return arrival;
}
