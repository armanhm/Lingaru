import { useCallback, useRef, useState } from "react";

/*
 * One search (a word, or a verb to conjugate): the text in the field and what
 * came back. `run` searches a term (a submit, a quick pick, the address) and
 * ignores an answer that arrives after a newer search began.
 *
 * status: idle | loading | done | notfound | rejected | failed
 */
// What the backend sends for a word it cannot make an entry of: the model's
// reply could not be parsed, so DictionaryLookupView answers 502 with
// {"detail": "Could not parse dictionary response. Try again."}. That is the
// "not found" case. Any other 502, and network errors, are failures worth a
// Retry; a 400 (such as a word that is too long) carries a message of its own.
const UNPARSABLE = /could not parse/i;

function classify(err) {
  const status = err?.response?.status;
  const detail = err?.response?.data?.detail;
  if (status === 404) return { status: "notfound" };
  if (status === 502 && typeof detail === "string" && UNPARSABLE.test(detail)) return { status: "notfound" };
  if (status >= 400 && status < 500) {
    return { status: "rejected", message: typeof detail === "string" ? detail : null };
  }
  return { status: "failed" };
}

export function useLookup(request, initial = "") {
  const [input, setInput] = useState(initial);
  const [state, setState] = useState({ status: "idle", term: "", result: null, message: null });
  const latest = useRef(0);

  const run = useCallback(
    async (raw) => {
      const term = String(raw ?? "").trim();
      if (!term) return;
      const mine = ++latest.current;
      setInput(term);
      setState({ status: "loading", term, result: null, message: null });
      try {
        const res = await request(term);
        if (mine !== latest.current) return;
        const result = res?.data?.result;
        setState(
          result
            ? { status: "done", term, result, message: null }
            : { status: "notfound", term, result: null, message: null },
        );
      } catch (err) {
        if (mine !== latest.current) return;
        setState({ message: null, ...classify(err), term, result: null });
      }
    },
    [request],
  );

  return { input, setInput, ...state, run };
}
