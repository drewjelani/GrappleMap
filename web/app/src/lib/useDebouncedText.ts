import { useCallback, useEffect, useRef, useState } from "react";

/**
 * A text input's own state, written back to `committed` (e.g. the URL) only after `delayMs`
 * without typing, so typing never waits for (or races with) URL updates. Changes of `committed`
 * from elsewhere (back/forward, links) replace the text unless an edit is still pending.
 * Returns [text, setText, flush]: `flush()` commits a pending edit immediately and returns the text.
 */
export function useDebouncedText(
  committed: string,
  commit: (text: string) => void,
  delayMs = 250,
): [string, (text: string) => void, () => string] {
  const [text, setTextState] = useState(committed);
  const latest = useRef({ text, commit });
  latest.current = { text, commit };
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current === null) setTextState(committed);
  }, [committed]);
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  const setText = useCallback(
    (next: string) => {
      setTextState(next);
      latest.current.text = next;
      if (timer.current !== null) clearTimeout(timer.current);
      timer.current = setTimeout(() => {
        timer.current = null;
        latest.current.commit(latest.current.text);
      }, delayMs);
    },
    [delayMs],
  );

  const flush = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    return latest.current.text;
  }, []);

  return [text, setText, flush];
}
