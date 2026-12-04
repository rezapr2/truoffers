'use client';

/**
 * Something a signed-out visitor tried to do (follow a takeaway, save an offer). It is remembered while they sign
 * in, including through the emailed link that may open in another tab, and PendingActions completes it once they
 * are signed in. Dismissing the sign-in forgets it.
 */
export type PendingAction = { kind: 'follow'; businessId: string; label?: string } | { kind: 'save'; offerId: string; label?: string };

const KEY = 'truoffers_pending_action';
// Long enough to fetch a code from email; short enough that a forgotten tap doesn't act days later
const FRESH_MS = 30 * 60_000;

export function rememberAction(action: PendingAction) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...action, at: Date.now() }));
  } catch {
    /* storage unavailable: the visitor taps again after signing in */
  }
}

export function forgetAction() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/** The remembered action, if still fresh; it is removed so it runs once. */
export function takeAction(): PendingAction | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    localStorage.removeItem(KEY);
    const { at, ...action } = JSON.parse(raw) as PendingAction & { at: number };
    return Date.now() - at < FRESH_MS ? action : null;
  } catch {
    return null;
  }
}
