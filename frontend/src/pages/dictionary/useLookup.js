import { useCallback, useRef, useState } from "react";

// A 404 is a real miss (not found). Any other 4xx is a refusal that carries
// its own message (such as a word that is too long) and gets no Retry. Network
// errors and 5xx, a parse failure included, are failures worth a Retry.
function classify(err) {
  const status = err?.response?.status;
  const detail = err?.response?.data?.detail;
  if (status === 404) return { status: "notfound" };
  if (status >= 400 && status < 500) {
    return { status: "rejected", message: typeof detail === "string" ? detail : null };
  }
  return { status: "failed" };
}

/*
 * One search (a word, or a verb to conjugate): the text in the field and what
 * came back. `run` searches a term (a submit, a quick pick, the address) and
 * ignores an answer that arrives after a newer search began.
 *
 * status: idle | loading | done | notfound | rejected | failed
 */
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
