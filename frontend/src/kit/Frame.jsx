import { useEffect, useRef, useState } from "react";
import { READY_MESSAGE, STATE_MESSAGE, frameSrc } from "./kitState";

/*
 * A screen on the board. The frame is an iframe of the kit page itself
 * (?frame=<route>), so the screen has its own viewport: the phone frame gets
 * the phone breakpoints, and the shell's fixed sky and menu sit inside the
 * frame. It loads when it scrolls near, and follows the control bar through
 * messages, so a change never reloads it. Inside, FrameApp runs.
 */
export function Frame({ screen, size, state, scale, title }) {
  const box = useRef(null);
  const frame = useRef(null);
  const latest = useRef(state);
  const [shown, setShown] = useState(() => typeof IntersectionObserver === "undefined");
  // Made once: later states arrive as messages.
  const [src] = useState(() => frameSrc(window.location.pathname, screen, state));

  useEffect(() => {
    latest.current = state;
    frame.current?.contentWindow?.postMessage({ type: STATE_MESSAGE, state }, "*");
  }, [state]);

  // A frame that loads after a change asks for the state once it listens.
  useEffect(() => {
    const onMessage = (event) => {
      const win = frame.current?.contentWindow;
      if (!win || event.source !== win || event.data?.type !== READY_MESSAGE) return;
      win.postMessage({ type: STATE_MESSAGE, state: latest.current }, "*");
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  useEffect(() => {
    if (shown) return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setShown(true);
      },
      { rootMargin: "800px 0px" },
    );
    observer.observe(box.current);
    return () => observer.disconnect();
  }, [shown]);

  return (
    <figure className="m-0 flex flex-col gap-2" style={{ width: size.width * scale }}>
      <div
        ref={box}
        className="relative overflow-hidden rounded-xl bg-card shadow-lg ring-1 ring-line"
        style={{ width: size.width * scale, height: size.height * scale }}
      >
        {shown && (
          <iframe
            ref={frame}
            title={title}
            src={src}
            data-screen={screen.id}
            width={size.width}
            height={size.height}
            className="absolute left-0 top-0 block border-0"
            style={{ transform: `scale(${scale})`, transformOrigin: "0 0" }}
          />
        )}
      </div>
      <figcaption className="text-caption text-fg-2">{title}</figcaption>
    </figure>
  );
}
