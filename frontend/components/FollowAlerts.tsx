'use client';

import { useEffect, useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import CodeInput from './CodeInput';
import LocalDealsToggle from './LocalDealsToggle';
import { Alert, btn, Field, inputClass, Modal, Toggle } from './ui';
import { BellIcon } from './icons';
import { currentSubscription, disablePush, enablePush, needsInstallForPush, pushSupported, vapidKey } from '@/lib/push';
import { track } from '@/lib/analytics';

/**
 * For someone following a takeaway: how they'll hear about its new offers ("You'll be notified of new offers by
 * email"), and a sheet to choose email and/or text messages. Text alerts go to a mobile confirmed with a code.
 * The choice covers every takeaway they follow. Push notifications are per device (this phone or browser).
 */
export default function FollowAlerts({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { user, refresh } = useAuth();
  const [phone, setPhone] = useState('');
  const [sent, setSent] = useState<{ phoneHint: string; devCode?: string } | null>(null);
  const [code, setCode] = useState('');
  const [addingPhone, setAddingPhone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // This device's push: null until known; 'unavailable' when the browser or the server can't do push
  const [device, setDevice] = useState<'on' | 'off' | 'install' | 'blocked' | 'unavailable' | null>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    void (async () => {
      const state = needsInstallForPush()
        ? 'install'
        : !pushSupported() || !(await vapidKey())
          ? 'unavailable'
          : Notification.permission === 'denied'
            ? 'blocked'
            : (await currentSubscription())
              ? 'on'
              : 'off';
      if (live) setDevice(state);
    })();
    return () => {
      live = false;
    };
  }, [open]);

  async function setDevicePush(on: boolean) {
    setBusy(true);
    setError(null);
    try {
      if (on) {
        const result = await enablePush();
        track('push_permission', { metadata: { result, from: 'alerts_sheet' } });
        setDevice(result === 'on' ? 'on' : result === 'denied' ? 'blocked' : 'unavailable');
      } else {
        await disablePush();
        setDevice('off');
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (!user) return null;

  const email = user.offerAlerts !== false;
  const sms = !!user.offerAlertsSms;
  const channels = [email && 'email', sms && 'text'].filter(Boolean).join(' and ');

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await refresh();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const patch = (body: object) => run(() => api('/users/me', { method: 'PATCH', body: JSON.stringify(body) }));

  return (
    <>
      <div className="flex items-center gap-3 flex-wrap text-sm font-bold">
        <span className={`inline-flex items-center gap-2 ${channels ? 'text-verified' : 'text-muted'}`}>
          <BellIcon className="w-4 h-4" />
          {channels ? `You’ll be notified of new offers by ${channels}` : 'Alerts are off, so you won’t hear about new offers'}
        </span>
        <button type="button" onClick={() => onOpenChange(true)} className={`${btn.link} text-sm`}>
          {channels ? 'Change' : 'Turn on alerts'}
        </button>
      </div>

      <Modal open={open} onClose={() => onOpenChange(false)} title="How should we tell you?">
        <div className="flex flex-col gap-5">
          <p className="text-sm text-muted -mt-1">When a takeaway you follow posts a new offer. This applies to every takeaway you follow.</p>
          {error && <Alert tone="danger">{error}</Alert>}
          {device === 'on' || device === 'off' ? (
            <Toggle
              checked={device === 'on'}
              disabled={busy}
              onChange={(v) => void setDevicePush(v)}
              label="Notifications on this device"
              hint="The quickest way to hear: a notification the moment they post."
            />
          ) : device === 'install' ? (
            <Alert tone="info">
              To get notifications on this iPhone or iPad, add TruOffers to your Home Screen (Share, then “Add to Home
              Screen”) and open it from there.
            </Alert>
          ) : device === 'blocked' ? (
            <Alert tone="info">Notifications are blocked for TruOffers in this browser. Allow them in the browser’s site settings to turn them on.</Alert>
          ) : null}
          <Toggle checked={email} onChange={(v) => patch({ offerAlerts: v })} label="Email" hint={user.email} />
          {user.offerAlertPhoneHint && !addingPhone ? (
            <div className="flex flex-col gap-1.5">
              <Toggle checked={sms} onChange={(v) => patch({ offerAlertsSms: v })} label="Text message" hint={`To your mobile ending ${user.offerAlertPhoneHint.replace(/^•+\s*/, '')}`} />
              <button type="button" onClick={() => setAddingPhone(true)} className={`${btn.link} text-[13px] self-start ml-14`}>
                Use another number
              </button>
            </div>
          ) : !addingPhone ? (
            <Toggle checked={false} onChange={() => setAddingPhone(true)} label="Text message" hint="We’ll check your mobile number with a code first." />
          ) : sent ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => {
                  await api('/users/me/alert-phone/verify', { method: 'POST', body: JSON.stringify({ code }) });
                  setSent(null);
                  setAddingPhone(false);
                  setCode('');
                  setPhone('');
                });
              }}
              className="flex flex-col gap-3 bg-surface rounded-2xl p-4"
            >
              <p className="text-sm">
                We texted a code to your mobile ending <strong>{sent.phoneHint.replace(/^•+\s*/, '')}</strong>.
              </p>
              {sent.devCode && <Alert tone="info">Development only: the code is {sent.devCode}</Alert>}
              <div className="max-w-xs">
                <CodeInput value={code} onChange={setCode} />
              </div>
              <div className="flex gap-2">
                <button type="submit" disabled={busy || code.length !== 6} className={btn.primary}>
                  {busy ? 'Checking…' : 'Turn on text alerts'}
                </button>
                <button type="button" onClick={() => setSent(null)} className={btn.secondary}>
                  Change number
                </button>
              </div>
            </form>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void run(async () => setSent(await api<{ phoneHint: string; devCode?: string }>('/users/me/alert-phone', { method: 'POST', body: JSON.stringify({ phone }) })));
              }}
              className="flex flex-col gap-3 bg-surface rounded-2xl p-4"
            >
              <Field label="Mobile number for text alerts">
                <input type="tel" required autoFocus autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="07700 900123" className={inputClass} />
              </Field>
              <div className="flex gap-2">
                <button type="submit" disabled={busy} className={btn.primary}>
                  {busy ? 'Sending…' : 'Text me a code'}
                </button>
                <button type="button" onClick={() => setAddingPhone(false)} className={btn.secondary}>
                  Cancel
                </button>
              </div>
            </form>
          )}
          <div className="border-t border-line pt-5">
            <LocalDealsToggle />
          </div>
          <button type="button" onClick={() => onOpenChange(false)} className={`${btn.primary} py-3`}>
            Done
          </button>
        </div>
      </Modal>
    </>
  );
}
