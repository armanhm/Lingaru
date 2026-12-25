import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { downloadMyData } from "../../api/account";
import { isWholeZip } from "../../lib/wholeZip";

const NAME = /filename="([\w.-]+)"/;

function saveFile(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // Some browsers read the address only after the click has returned.
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/*
 * The download of the learner's data, shared by the Your data group and the
 * delete dialog: `state` is idle, running, done, limited (too many today) or
 * failed; `bytes` is what has arrived. Done means a whole file: one that was cut
 * off on its way arrives as a success too, and is not saved.
 */
export function useDataDownload() {
  const { i18n } = useTranslation();
  const [state, setState] = useState("idle");
  const [bytes, setBytes] = useState(0);
  const running = useRef(false);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const start = useCallback(async () => {
    if (running.current) return;
    running.current = true;
    setBytes(0);
    setState("running");
    let end = "done";
    try {
      const lang = i18n.language?.split("-")[0];
      const res = await downloadMyData(lang, (n) => alive.current && setBytes(n));
      if (!(await isWholeZip(res.data))) throw new Error("the ZIP is cut off");
      // Saved even when the learner has left the page meanwhile: they asked for it.
      saveFile(new Blob([res.data], { type: "application/zip" }), NAME.exec(res.headers?.["content-disposition"] ?? "")?.[1] ?? "lingaru.zip");
    } catch (err) {
      end = err?.response?.status === 429 ? "limited" : "failed";
    }
    running.current = false;
    if (alive.current) setState(end);
  }, [i18n]);

  return { state, bytes, start };
}
