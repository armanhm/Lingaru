import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { frenchSpaces } from "../../../lib/text";
import { markWords } from "./markWords";
import { placeCard } from "./placeCard";
import { sentenceAround } from "./sentence";
import { WordCard } from "./WordCard";

/*
 * A reading text in the language being learned, with the words the page
 * knows the meaning of marked (markWords: whole words, ignoring case, phrases
 * first, the first occurrence only). `items` are { text, meaning }; `lang` is
 * the text's language and `meaningLang` the meanings'. Mark only the text
 * being learned, never its translation.
 *
 * A blank line parts the text into paragraphs; a single line break stays a
 * line break inside its paragraph. French is shown with no-break spaces at
 * its signs (frenchSpaces); words are found and sentences cut in the text as
 * written. A marked word is a button (an inline one,
 * so a phrase wraps like the words around it) with a soft dotted underline.
 * Enter, Space or a tap opens its WordCard just under it (placeCard: under
 * a wrapped phrase's last line, or above its first line when under would
 * reach the glass menu or the bottom of the screen). The card takes focus, and
 * Tab goes from it on to the rest of the text. Escape, or a
 * tap anywhere outside the card, closes it and gives focus back to the word;
 * focus moving on (Tab, or a tap on another word) closes it and leaves focus
 * where it went. `action` ({ label, onClick(item) }) is the card's one action.
 * `actions` (a list of WordCard actions, or a function of the item giving
 * one, for a state per word) is shown instead when given; each one's
 * `onClick(item, { sentence })` also gets the sentence this occurrence of the
 * word was read in (sentenceAround: at most 300 characters, the word in it).
 */

function toParagraphs(segments) {
  const paragraphs = [[]];
  segments.forEach((segment, key) => {
    if (segment.type === "word") {
      paragraphs.at(-1).push({ ...segment, key });
      return;
    }
    segment.value.split(/[^\S\n]*\n[^\S\n]*\n\s*/).forEach((part, i) => {
      if (i > 0) paragraphs.push([]);
      if (part) paragraphs.at(-1).push({ ...segment, value: part, key: `${key}.${i}` });
    });
  });
  return paragraphs.filter((p) => p.some((s) => s.type === "word" || s.value.trim()));
}

// The room the glass menu takes at the bottom of the screen (--menu-clearance,
// the safe area only in focus), in px.
function menuClearance() {
  const probe = document.createElement("div");
  probe.style.cssText = "position:fixed;visibility:hidden;pointer-events:none;height:var(--menu-clearance,0px)";
  document.body.appendChild(probe);
  const height = probe.offsetHeight;
  probe.remove();
  return height;
}

const WORD =
  "cursor-pointer rounded-sm underline decoration-accent decoration-dotted decoration-[1.5px] underline-offset-[5px] " +
  "hover:decoration-solid aria-expanded:decoration-solid " +
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent";

// Where each segment starts in the text (the segments join to the text).
function segmentStarts(segments) {
  let at = 0;
  return segments.map((segment) => {
    const start = at;
    at += segment.value.length;
    return start;
  });
}

export function MarkedText({ text, items, lang, meaningLang, action, actions }) {
  const segments = useMemo(() => markWords(text, items), [text, items]);
  const starts = useMemo(() => segmentStarts(segments), [segments]);
  const paragraphs = useMemo(() => toParagraphs(segments), [segments]);
  const [open, setOpen] = useState(null); // the open word's item index
  const cardId = useId();
  const rootRef = useRef(null);
  const cardRef = useRef(null);
  const wordRefs = useRef(new Map());

  const toggle = (index) => setOpen((current) => (current === index ? null : index));

  // Place the card by its word (placeCard), inside the text's width, then
  // move focus into it, all before paint. Placed again on resize.
  useLayoutEffect(() => {
    if (open === null) return undefined;
    const measure = () => {
      const root = rootRef.current;
      const word = wordRefs.current.get(open);
      const card = cardRef.current;
      if (!root || !word || !card) return;
      const lines = word.getClientRects();
      const whole = word.getBoundingClientRect();
      const place = placeCard({
        box: root.getBoundingClientRect(),
        first: lines[0] || whole,
        last: lines[lines.length - 1] || whole,
        card: { width: card.offsetWidth, height: card.offsetHeight },
        bottom: window.innerHeight - menuClearance(),
      });
      card.style.left = `${place.left}px`;
      card.style.top = `${place.top}px`;
      card.dataset.placement = place.placement;
    };
    measure();
    cardRef.current?.focus({ preventScroll: true });
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [open]);

  // While a card is open: Escape closes it, and so does a tap outside it (a
  // tap on its own word is that word's toggle).
  useEffect(() => {
    if (open === null) return undefined;
    const word = wordRefs.current.get(open);
    const close = (giveFocusBack) => {
      setOpen(null);
      if (giveFocusBack) word?.focus({ preventScroll: true });
    };
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      close(true);
    };
    const onClick = (e) => {
      if (cardRef.current?.contains(e.target) || word?.contains(e.target)) return;
      // Focus goes back to the word unless the tap gave it to something else.
      const active = document.activeElement;
      close(!active || active === document.body);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onClick);
    };
  }, [open]);

  const onCardBlur = (e) => {
    const to = e.relatedTarget;
    if (!to || cardRef.current?.contains(to) || to === wordRefs.current.get(open)) return;
    setOpen(null);
  };

  const renderWord = (segment) => {
    const isOpen = open === segment.index;
    const item = items[segment.index];
    const cardActions = () => {
      const list = typeof actions === "function" ? actions(item) : actions;
      const start = starts[segment.key];
      const sentence = () => sentenceAround(text || "", start, start + segment.value.length);
      return (list || []).map((a) => ({ ...a, onClick: () => a.onClick(item, { sentence: sentence() }) }));
    };
    return (
      <span key={segment.key}>
        <span
          ref={(el) => {
            if (el) wordRefs.current.set(segment.index, el);
            else wordRefs.current.delete(segment.index);
          }}
          role="button"
          tabIndex={0}
          aria-haspopup="dialog"
          aria-expanded={isOpen}
          aria-controls={isOpen ? cardId : undefined}
          className={WORD}
          onClick={() => toggle(segment.index)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" && e.key !== " ") return;
            e.preventDefault();
            toggle(segment.index);
          }}
        >
          {frenchSpaces(segment.value, lang)}
        </span>
        {isOpen && (
          <WordCard
            ref={cardRef}
            id={cardId}
            word={item.text}
            meaning={segment.meaning}
            lang={lang}
            meaningLang={meaningLang}
            action={action && { label: action.label, onClick: () => action.onClick(item) }}
            actions={actions ? cardActions() : undefined}
            onBlur={onCardBlur}
            className="absolute top-0 left-0 z-20"
          />
        )}
      </span>
    );
  };

  return (
    <div ref={rootRef} lang={lang} className="relative min-w-0 [overflow-wrap:anywhere]">
      {paragraphs.map((paragraph, i) => (
        <p key={i} className="m-0 mt-5 whitespace-pre-line first:mt-0">
          {paragraph.map((segment) => (segment.type === "word" ? renderWord(segment) : frenchSpaces(segment.value, lang)))}
        </p>
      ))}
    </div>
  );
}

export default MarkedText;
