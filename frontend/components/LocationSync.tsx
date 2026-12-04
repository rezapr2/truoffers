'use client';

import { useEffect, useRef } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { rememberPostcode, useSavedLocation } from '@/lib/location';

/**
 * Keeps a signed-in person's location with their account: a new location is saved as their postcode, and a
 * browser with no location yet starts from the postcode on the account.
 */
export default function LocationSync() {
  const { user } = useAuth();
  const saved = useSavedLocation();
  const restored = useRef(false);
  const synced = useRef<string | null>(null);

  useEffect(() => {
    if (!user) return;
    if (!saved) {
      if (user.postcode && !restored.current) {
        restored.current = true;
        rememberPostcode(user.postcode);
      }
      return;
    }
    const postcode = saved.postcode ?? saved.area;
    if (!postcode || postcode === user.postcode || postcode === synced.current) return;
    synced.current = postcode;
    void api('/users/me', { method: 'PATCH', body: JSON.stringify({ postcode }) }).catch(() => {
      synced.current = null;
    });
  }, [user, saved]);

  return null;
}
