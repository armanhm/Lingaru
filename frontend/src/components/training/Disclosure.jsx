import { useId, useState } from "react";
import { ChevronDownIcon } from "../icons";
import { GLASS_FOCUS, cx } from "../ui";

/**
 * A heading that opens and closes what is under it: a button with its state,
 * in a heading of the level given by `as`.
 */
export function Disclosure({ title, as: Heading = "h3", defaultOpen = false, className, titleClass, children }) {
  const [open, setOpen] = useState(defaultOpen);
  const bodyId = useId();
  return (
    <div className={className}>
      <Heading className="m-0">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen(!open)}
          className={cx(
            "flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-md px-1 text-left text-fg",
            titleClass,
            GLASS_FOCUS,
          )}
        >
          <span className="min-w-0 break-words">{title}</span>
          <ChevronDownIcon
            mono
            size={16}
            className={cx(
              "shrink-0 transition-transform duration-150 ease-out motion-reduce:transition-none",
              open && "rotate-180",
            )}
          />
        </button>
      </Heading>
      <div id={bodyId} hidden={!open}>
        {children}
      </div>
    </div>
  );
}
