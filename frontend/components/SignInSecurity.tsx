'use client';

import { useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import CodeInput from './CodeInput';
import { Alert, btn, Field, inputClass } from './ui';
import { PhoneIcon, ShieldIcon } from './icons';

/**
 * Optional sign-in codes by text for business and supplier accounts: after the password, Business login asks for a
 * 6-digit code sent to this mobile. Setting it up proves the number; turning it off needs the password.
 */
export default function SignInSecurity() {
  const { user, refresh } = useAuth();
  const enabled = !!user?.smsTwoFactor?.enabled;
  const [phone, setPhone] = useState('');
  const [sent, setSent] = useState<{ phoneHint: string; devCode?: string } | null>(null);
  const [code, setCode] = useState('');
  const [turningOff, setTurningOff] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const sendCode = () =>
    run(async () => {
      setSent(await api<{ phoneHint: string; devCode?: string }>('/auth/sms-2fa/start', { method: 'POST', body: JSON.stringify({ phone }) }));
      setCode('');
    });

  const turnOn = (e: React.FormEvent) => {
    e.preventDefault();
    return run(async () => {
      await api('/auth/sms-2fa/enable', { method: 'POST', body: JSON.stringify({ code }) });
      await refresh();
      setSent(null);
      setPhone('');
      setNotice('Done. From now on we’ll text you a code each time you sign in.');
    });
  };

  const turnOff = (e: React.FormEvent) => {
    e.preventDefault();
    return run(async () => {
      await api('/auth/sms-2fa/disable', { method: 'POST', body: JSON.stringify({ password: password || undefined }) });
      await refresh();
      setTurningOff(false);
      setPassword('');
      setNotice('Sign-in codes by text are off.');
    });
  };

  return (
    <section className="border border-line rounded-3xl p-6 md:p-7 flex flex-col gap-4 max-w-2xl">
      <div className="flex items-start gap-4">
        <span className={`w-11 h-11 rounded-2xl flex items-center justify-center flex-none ${enabled ? 'bg-verified/10 text-verified' : 'bg-surface text-muted'}`}>
          <ShieldIcon className="w-5 h-5" />
        </span>
        <div className="flex-1 min-w-0">
          <h2 className="font-display text-lg font-extrabold">
            Sign-in codes by text <span className={`ml-1.5 text-[12px] font-extrabold rounded-full px-2.5 py-0.5 align-middle ${enabled ? 'bg-verified/10 text-verified' : 'bg-surface text-muted'}`}>{enabled ? 'On' : 'Off'}</span>
          </h2>
          <p className="text-sm text-ink-soft mt-1 leading-relaxed">
            {enabled
              ? `After your password, we text a 6-digit code to your mobile ending ${user?.smsTwoFactor?.phoneHint?.replace(/^•+\s*/, '')}. Someone with your password still can’t get in without your phone.`
              : 'Optional extra protection: after your password, we text a 6-digit code to your mobile. Someone with your password can’t get in without your phone.'}
          </p>
        </div>
      </div>

      {error && <Alert tone="danger">{error}</Alert>}
      {notice && <Alert tone="success">{notice}</Alert>}

      {enabled ? (
        turningOff ? (
          <form onSubmit={turnOff} className="flex flex-col gap-3">
            <Field label="Your password" hint="Leave it blank if you sign in with Google or Apple.">
              <input type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
            </Field>
            <div className="flex gap-2 flex-wrap">
              <button type="submit" disabled={busy} className={btn.danger}>
                {busy ? 'Turning off…' : 'Turn off codes by text'}
              </button>
              <button type="button" onClick={() => setTurningOff(false)} className={btn.secondary}>
                Keep them on
              </button>
            </div>
          </form>
        ) : (
          <button type="button" onClick={() => setTurningOff(true)} className={`${btn.secondary} self-start`}>
            Turn off
          </button>
        )
      ) : sent ? (
        <form onSubmit={turnOn} className="flex flex-col gap-3">
          <p className="text-sm text-ink-soft">
            We texted a code to your mobile ending <span className="font-bold text-ink">{sent.phoneHint.replace(/^•+\s*/, '')}</span>. Enter it to turn this on.
          </p>
          {sent.devCode && <Alert tone="info">Development only: the code is {sent.devCode}</Alert>}
          <div className="max-w-xs">
            <CodeInput value={code} onChange={setCode} />
          </div>
          <div className="flex gap-2 flex-wrap">
            <button type="submit" disabled={busy || code.length !== 6} className={btn.primary}>
              {busy ? 'Checking…' : 'Turn on'}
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
            void sendCode();
          }}
          className="flex flex-col sm:flex-row gap-3 sm:items-end"
        >
          <Field label="UK mobile number">
            <input
              type="tel"
              required
              autoComplete="tel"
              inputMode="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="07700 900123"
              className={inputClass}
            />
          </Field>
          <button type="submit" disabled={busy} className={`${btn.primary} flex-none`}>
            <PhoneIcon className="w-4 h-4" />
            {busy ? 'Sending…' : 'Text me a code'}
          </button>
        </form>
      )}
    </section>
  );
}
