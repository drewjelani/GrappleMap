import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigationType } from "react-router";

/** How long to keep trying to restore a scroll position while the page grows to its height. */
const RESTORE_MS = 1500;

/**
 * Scroll restoration for the (non-data) router: a new page (pathname change) opens at the top,
 * Back/Forward return to where that history entry was scrolled to, and query-only changes
 * (filters, view, paging) leave the scroll position alone.
 */
export function ScrollManager() {
  const location = useLocation();
  const navType = useNavigationType();
  const saved = useRef(new Map<string, number>());
  const lastY = useRef(0);
  const previous = useRef<{ key: string; pathname: string } | null>(null);

  useEffect(() => {
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
    const onScroll = () => {
      lastY.current = window.scrollY;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useLayoutEffect(() => {
    const prev = previous.current;
    previous.current = { key: location.key, pathname: location.pathname };
    if (!prev || prev.key === location.key) return;
    // Remember where the entry we're leaving was (its page is still the one scrolled).
    saved.current.set(prev.key, lastY.current);
    const samePage = prev.pathname === location.pathname;
    if (navType === "REPLACE" || (navType === "PUSH" && samePage)) {
      // The same page with a new query: stay, and carry the position over to the new entry.
      saved.current.set(location.key, lastY.current);
      return;
    }
    const target = navType === "POP" ? (saved.current.get(location.key) ?? (samePage ? null : 0)) : 0;
    if (target === null) return;
    window.scrollTo(0, target);
    lastY.current = target;
    if (target === 0) return;
    // The page may not be tall enough yet (thumbnails, lazy content): retry for a moment, unless
    // the user starts scrolling themselves.
    const until = performance.now() + RESTORE_MS;
    let frame = 0;
    const stop = () => cancelAnimationFrame(frame);
    const inputs = ["wheel", "touchstart", "keydown"] as const;
    for (const e of inputs) window.addEventListener(e, stop, { passive: true, once: true });
    const retry = () => {
      if (Math.abs(window.scrollY - target) < 2 || performance.now() > until) return;
      window.scrollTo(0, target);
      frame = requestAnimationFrame(retry);
    };
    frame = requestAnimationFrame(retry);
    return () => {
      stop();
      for (const e of inputs) window.removeEventListener(e, stop);
    };
  }, [location.key, location.pathname, navType]);

  return null;
}
