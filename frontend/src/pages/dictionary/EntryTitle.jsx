import AudioPlayButton from "../../components/AudioPlayButton";

/*
 * The word of an entry or the verb conjugated, as the page's h1 in the
 * reading title's type (the ReadingSheet title: 28 px, 32 px from sm), with
 * its play button beside it. Not a tab stop: the page moves focus to it
 * through `titleRef` (after a quick pick, the Conjugate link or a retry).
 */
export function EntryTitle({ word, lang, titleRef }) {
  return (
    <div className="mb-3 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <h1
        ref={titleRef}
        tabIndex={-1}
        className="m-0 min-w-0 break-words text-[28px] leading-[1.2] font-semibold tracking-[-0.015em] text-fg [overflow-wrap:anywhere] focus:outline-hidden sm:text-[32px]"
      >
        <span lang={lang}>{word}</span>
      </h1>
      <AudioPlayButton text={word} lang={lang} />
    </div>
  );
}
