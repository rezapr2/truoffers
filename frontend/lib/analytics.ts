import { api } from './api';
import { analyticsAllowed } from './consent';

/** A random id for this visit, kept in the tab only after analytics consent; otherwise none is created or read. */
function sessionId(): string | undefined {
  if (typeof window === 'undefined' || !analyticsAllowed()) return undefined;
  let sid = sessionStorage.getItem('truoffers_sid');
  if (!sid) {
    sid = `s-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    sessionStorage.setItem('truoffers_sid', sid);
  }
  return sid;
}

export interface TrackPayload {
  businessId?: string;
  offerId?: string;
  supplierId?: string;
  postcodeArea?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Fire-and-forget analytics event (taxonomy per blueprint section 16.2). The customer funnel: postcode_search,
 * filter_apply, offer_detail_view (offer opened), code_copy, order_click, call_click, follow, sign_up.
 * Events are counted with or without consent; only with it do they carry the visit id (see lib/consent.ts).
 */
export function track(eventName: string, payload: TrackPayload = {}) {
  try {
    void api('/events', {
      method: 'POST',
      body: JSON.stringify({ eventName, sessionId: sessionId(), ...payload }),
    }).catch(() => {});
  } catch {
    /* never break the UI for analytics */
  }
}
