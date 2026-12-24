'use client';

import { useSyncExternalStore } from 'react';

const EVERY_MS = 10_000;
let now = 0;
let timer: ReturnType<typeof setInterval> | undefined;
const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  // One clock for the page, however many offers count down on it
  if (!timer) {
    now = Date.now();
    timer = setInterval(() => {
      now = Date.now();
      listeners.forEach((listener) => listener());
    }, EVERY_MS);
  }
  return () => {
    listeners.delete(onChange);
    if (listeners.size === 0) {
      clearInterval(timer);
      timer = undefined;
    }
  };
}

const read = () => now || (now = Date.now());

/**
 * The time, kept current every ten seconds, for "Ends in 2h 15m". Null on the server and while hydrating: a page may
 * have been rendered a while ago, so the first render uses words that don't depend on the minute.
 */
export function useNow(): Date | null {
  const time = useSyncExternalStore(subscribe, read, () => null);
  return time === null ? null : new Date(time);
}
