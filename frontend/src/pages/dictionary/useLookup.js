import { useCallback, useRef, useState } from "react";

/*
 * One search (a word, or a verb to conjugate): the text in the field and what
 * came back. `run` searches a term (a submit, a quick pick, the address) and
 * ignores an answer that arrives after a newer search began.
 *
 * status: idle | loading | done | notfound | failed
 */
export function useLookup(request, initial = "") {
  const [input, setInput] = useState(initial);
  const [state, setState] = useState({ status: "idle", term: "", result: null });
  const latest = useRef(0);

  const run = useCallback(
    async (raw) => {
      const term = String(raw ?? "").trim();
      if (!term) return;
      const mine = ++latest.current;
      setInput(term);
      setState({ status: "loading", term, result: null });
      try {
        const res = await request(term);
        if (mine !== latest.current) return;
        const result = res?.data?.result;
        setState(result ? { status: "done", term, result } : { status: "notfound", term, result: null });
      } catch (err) {
        if (mine !== latest.current) return;
        const notFound = err?.response?.status === 404;
        setState({ status: notFound ? "notfound" : "failed", term, result: null });
      }
    },
    [request],
  );

  return { input, setInput, ...state, run };
}
