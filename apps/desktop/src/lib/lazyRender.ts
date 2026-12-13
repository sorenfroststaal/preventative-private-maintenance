/**
 * Helpers that keep long lists cheap to draw (wish 13.12.2026: Økonomi › Posteringer was slow, and the
 * whole app with it). With thousands of rows, each with dropdowns over every category, company and item,
 * the list drew more than a million DOM elements; these draw only what the user can reach right now.
 */
import { useCallback, useEffect, useRef, useState } from "react";

/** `value`, but only once it has stopped changing for `ms` (so a query does not run on every keystroke). */
export function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    if (Object.is(value, debounced)) return;
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms, debounced]);
  return debounced;
}

/**
 * A dropdown whose full option list is only rendered once the user reaches it (focus, pointer or key).
 * Until then it renders just the current value, so a row costs a few elements instead of hundreds.
 * Spread `props` on the `<select>`; render every option only when `open`.
 */
export function useOpenOnFirstUse(): {
  open: boolean;
  props: { onFocus(): void; onPointerDown(): void; onMouseDown(): void; onKeyDown(): void };
} {
  const [open, setOpen] = useState(false);
  const show = useCallback(() => setOpen(true), []);
  return {
    open,
    props: { onFocus: show, onPointerDown: show, onMouseDown: show, onKeyDown: show },
  };
}

/**
 * How many of `total` rows to draw: `step` at first, `step` more each time the sentinel (a row placed
 * after the drawn rows) scrolls into view or `more()` is called. Starts over when `resetKey` changes
 * (a new search, period or filter).
 */
export function useProgressiveCount(total: number, resetKey: string, step = 150) {
  const [count, setCount] = useState(step);
  const [key, setKey] = useState(resetKey);
  if (key !== resetKey) {
    setKey(resetKey);
    setCount(step);
  }
  const more = useCallback(() => setCount((c) => c + step), [step]);
  const observer = useRef<IntersectionObserver | null>(null);
  const sentinel = useCallback(
    (el: Element | null) => {
      observer.current?.disconnect();
      observer.current = null;
      if (!el || typeof IntersectionObserver === "undefined") return;
      observer.current = new IntersectionObserver(
        (entries) => entries.some((e) => e.isIntersecting) && more(),
        { rootMargin: "600px" },
      );
      observer.current.observe(el);
    },
    [more],
  );
  useEffect(() => () => observer.current?.disconnect(), []);
  const shown = Math.min(total, count);
  return { shown, hasMore: shown < total, more, sentinel };
}
