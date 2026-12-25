import { GLASS_FOCUS, cx } from "../ui";

// One phrase to tap into the text: the French, and what it means under it.
export function PhraseButton({ fr, en, onInsert, disabled }) {
  return (
    <button
      type="button"
      onClick={() => onInsert(fr)}
      disabled={disabled}
      className={cx(
        "min-h-11 w-full cursor-pointer rounded-md border border-line bg-card px-3 py-2 text-left",
        "transition-colors duration-150 ease-out motion-reduce:transition-none hover:border-accent",
        "disabled:cursor-not-allowed disabled:opacity-60",
        GLASS_FOCUS,
      )}
    >
      <span lang="fr" className="block break-words text-body text-fg">
        {fr}
      </span>
      {en && (
        <>
          {" "}
          <span lang="en" className="block break-words text-small text-fg-2">
            {en}
          </span>
        </>
      )}
    </button>
  );
}
