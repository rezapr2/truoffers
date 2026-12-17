'use client';

import { useState } from 'react';
import { btn, EmptyState, Feedback, Field, inputClass, Modal, Spinner, Tag } from '@/components/ui';
import { PlusIcon } from '@/components/icons';
import { api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useAction, useApi } from '@/lib/hooks';
import { date, dateTime, humanise } from '@/lib/format';
import { AdminPage, RequireCapability, Table, Td, Th } from '../_components/admin-ui';

interface Staff {
  _id: string;
  name: string;
  email: string;
  role: string;
  status: string;
  lastLoginAt?: string;
  createdAt: string;
  twoFactor?: { enabled?: boolean; enrolledAt?: string };
}

const ROLES = [
  { value: 'moderator', label: 'Moderator', hint: 'Claims, offers, reports. Can suggest a suspension.' },
  { value: 'admin', label: 'Admin', hint: 'Moderator rights plus businesses, users, suspensions and view-as.' },
  { value: 'super_admin', label: 'Super admin', hint: 'Everything, including plans, money, settings and this team.' },
];

// Why an invite email did not go out, or null when it did.
function emailProblem(status?: string): string | null {
  if (status === 'sent') return null;
  if (status === 'failed') return 'The invite email could not be sent. The reason is in the email log under Notifications.';
  if (status === 'logged') return 'Email sending is not set up, so the invite was only written to the email log.';
  if (status === 'disabled') return 'The “Invitation to the admin team” email is turned off in Notifications, so no invite went out.';
  return 'The invite email was not sent.';
}

function Team() {
  const { user } = useAuth();
  const { data, error, reload } = useApi<Staff[]>('/admin/team');
  const action = useAction();
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ email: '', name: '', role: 'moderator' });
  const [inviteLink, setInviteLink] = useState<{ email: string; link: string } | null>(null);

  const add = async () => {
    const email = form.email;
    const result = await action.run('add', () => api<{ emailStatus?: string; devSetPasswordUrl?: string }>('/admin/team', { method: 'POST', body: JSON.stringify(form) }), `${email} added as ${humanise(form.role)}. Invite email sent.`);
    if (result) {
      const problem = emailProblem(result.emailStatus);
      if (problem) {
        action.setNotice(null);
        action.setError(`${email} was added as ${humanise(form.role)}, but: ${problem} Use “Send invite” to try again.`);
      }
      setInviteLink(result.devSetPasswordUrl ? { email, link: result.devSetPasswordUrl } : null);
      setAdding(false);
      setForm({ email: '', name: '', role: 'moderator' });
      await reload();
    }
  };

  const resendInvite = async (s: Staff) => {
    const result = await action.run(s._id, () => api<{ link: string; emailStatus?: string }>(`/admin/team/${s._id}/invite`, { method: 'POST' }), `Invite email sent to ${s.email}`);
    if (result) {
      const problem = emailProblem(result.emailStatus);
      if (problem) {
        action.setNotice(null);
        action.setError(`${problem} You can send them the link below yourself.`);
      }
      setInviteLink({ email: s.email, link: result.link });
    }
  };

  const setRole = (id: string, role: string) => action.run(id, () => api(`/admin/team/${id}`, { method: 'PATCH', body: JSON.stringify({ role }) }), 'Role changed').then(() => reload());
  const remove = (s: Staff) => {
    if (!window.confirm(`Remove ${s.name} from the admin team? Their account becomes a normal customer account.`)) return;
    void action.run(s._id, () => api(`/admin/team/${s._id}`, { method: 'DELETE' }), 'Removed from the team').then(() => reload());
  };
  const reset2fa = (s: Staff) => {
    if (!window.confirm(`Reset ${s.name}’s two-factor sign-in? They will set it up again at their next sign-in.`)) return;
    void action.run(s._id, () => api(`/admin/team/${s._id}/reset-2fa`, { method: 'POST' }), 'Two-factor sign-in reset').then(() => reload());
  };

  return (
    <AdminPage
      title="Admin team"
      subtitle="Everyone with access to this panel. Two-factor sign-in is required for every staff account."
      actions={
        <button className={btn.primary} onClick={() => setAdding(true)}>
          <PlusIcon className="w-4 h-4" /> Add staff
        </button>
      }
    >
      <Feedback error={action.error ?? error} notice={action.notice} className="mb-4" />
      {inviteLink && (
        <Feedback notice={`Set-password link for ${inviteLink.email} (works for 7 days): ${inviteLink.link}`} className="mb-4 break-all" />
      )}
      {!data ? (
        <Spinner />
      ) : data.length === 0 ? (
        <EmptyState title="No staff" />
      ) : (
        <Table minWidth={860}>
          <thead className="bg-surface">
            <tr>
              <Th>Name</Th>
              <Th>Role</Th>
              <Th>Two-factor</Th>
              <Th>Last login</Th>
              <Th>Added</Th>
              <Th />
            </tr>
          </thead>
          <tbody>
            {data.map((s) => {
              const self = s._id === user?.id;
              return (
                <tr key={s._id} className="border-t border-line">
                  <Td>
                    <div className="font-extrabold">
                      {s.name} {self && <Tag tone="info">You</Tag>}
                    </div>
                    <div className="text-[12.5px] text-muted">{s.email}</div>
                  </Td>
                  <Td>
                    <select
                      aria-label="Role"
                      disabled={self || !!action.busy}
                      value={['support_admin'].includes(s.role) ? 'moderator' : s.role === 'sales_admin' ? 'admin' : s.role}
                      onChange={(e) => setRole(s._id, e.target.value)}
                      className="bg-surface border border-line rounded-xl px-3 py-2 text-sm font-bold"
                    >
                      {ROLES.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </Td>
                  <Td>{s.twoFactor?.enabled ? <Tag tone="good">On since {date(s.twoFactor.enrolledAt)}</Tag> : <Tag tone="warn">Set up at next sign-in</Tag>}</Td>
                  <Td className="text-[13px] whitespace-nowrap">{s.lastLoginAt ? dateTime(s.lastLoginAt) : 'Never'}</Td>
                  <Td className="text-[13px] whitespace-nowrap">{date(s.createdAt)}</Td>
                  <Td>
                    {!self && (
                      <div className="flex gap-2 justify-end">
                        <button className={btn.small} disabled={!!action.busy} onClick={() => void resendInvite(s)}>
                          Send invite
                        </button>
                        {s.twoFactor?.enabled && (
                          <button className={btn.small} disabled={!!action.busy} onClick={() => reset2fa(s)}>
                            Reset 2FA
                          </button>
                        )}
                        <button className={btn.smallDanger} disabled={!!action.busy} onClick={() => remove(s)}>
                          Remove
                        </button>
                      </div>
                    )}
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}

      <Modal
        open={adding}
        onClose={() => setAdding(false)}
        title="Add staff"
        footer={
          <>
            <button className={btn.secondary} onClick={() => setAdding(false)}>
              Cancel
            </button>
            <button className={btn.primary} disabled={!form.email.includes('@') || !!action.busy} onClick={add}>
              Add
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-4">
          <Field label="Email" hint="An existing account is promoted, or a new one is made. Either way they get an email with a link to set a password." required>
            <input type="email" className={inputClass} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
          <Field label="Name">
            <input className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <Field label="Role">
            <div className="flex flex-col gap-2">
              {ROLES.map((r) => (
                <label key={r.value} className={`rounded-2xl px-4 py-3 cursor-pointer border ${form.role === r.value ? 'border-primary bg-tint-blue' : 'border-line'}`}>
                  <input type="radio" name="role" className="sr-only" checked={form.role === r.value} onChange={() => setForm({ ...form, role: r.value })} />
                  <div className="font-extrabold text-sm">{r.label}</div>
                  <div className="text-[12.5px] text-muted">{r.hint}</div>
                </label>
              ))}
            </div>
          </Field>
        </div>
      </Modal>
    </AdminPage>
  );
}

export default function AdminTeamPage() {
  return (
    <RequireCapability capability="team.manage">
      <Team />
    </RequireCapability>
  );
}
