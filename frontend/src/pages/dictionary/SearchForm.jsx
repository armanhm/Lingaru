import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { READING_FOCUS } from "../../components/patterns/reading";
import { Button, Input, cx } from "../../components/ui";
import { isPlainClick } from "./isPlainClick";

/* The search field and its button. A search happens on submit only. */
export function SearchForm({ value, onChange, onSubmit, loading, label, placeholder, inputRef }) {
  const { t } = useTranslation();
  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(value);
      }}
      className="flex min-w-0 gap-2"
    >
      <Input
        ref={inputRef}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
        placeholder={placeholder}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        className="min-w-0 flex-1"
      />
      <Button type="submit" disabled={loading || !value.trim()}>
        {t("dictionary.searchButton")}
      </Button>
    </form>
  );
}

/*
 * Suggestions as plain ink links, not chips. Each is a real link (it opens the
 * same search from the address) that searches in place.
 */
export function QuickPicks({ title, picks, hrefFor, onPick, lang }) {
  return (
    <div className="mt-6">
      <p className="m-0 text-small text-fg-2">{title}</p>
      <ul role="list" className="m-0 mt-1 flex list-none flex-wrap gap-x-2 p-0">
        {picks.map((pick) => (
          <li key={pick}>
            <Link
              to={hrefFor(pick)}
              lang={lang}
              onClick={(e) => {
                if (!isPlainClick(e)) return;
                e.preventDefault();
                onPick(pick);
              }}
              className={cx(
                "inline-flex min-h-11 items-center rounded-sm px-1 text-body text-fg underline decoration-line-strong underline-offset-4 hover:text-accent-strong",
                READING_FOCUS,
              )}
            >
              {pick}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
