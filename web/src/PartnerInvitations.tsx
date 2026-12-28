import { AdminTable, Modal, Facts } from './AdminTable';
import { Status, date } from './AdminShared';
import { useEffect, useState } from 'react';
import type { Api } from './AdminShared';
export function PartnerInvitations({ api }: { api: Api }) {
  const [inviting, setInviting] = useState(false);
  type Invitation = { id: string; email: string; name: string; state: string; expires_at: string };
  type Member = {
    user_id: string;
    outlet_id: string;
    outlet_name: string;
    partner_name: string;
    name: string;
    email: string;
    manages_business: number;
    shop_phone: string | null;
    login_phones: string | null;
  };
  const [focus, setFocus] = useState<(Invitation & { invite: true }) | (Member & { invite?: false }) | null>(
    null,
  );
  const [outlets, setOutlets] = useState<import('./AdminShared').OutletSummary[]>([]),
    [invites, setInvites] = useState<Invitation[]>([]),
    [members, setMembers] = useState<Member[]>([]),
    [email, setEmail] = useState(''),
    [name, setName] = useState(''),
    [selected, setSelected] = useState<string[]>([]),
    [reason, setReason] = useState(''),
    [error, setError] = useState(''),
    [status, setStatus] = useState(''),
    [busy, setBusy] = useState(false);
  function loginPhone(member: Member, phone: string, link: boolean) {
    const warning = link
      ? `Is ${phone} personal to ${member.email}? It will grant access to all their branches, even if the shop contact changes. Never link a shared phone.`
      : `Remove ${phone} from ${member.email} and end their mobile sessions?`;
    if (window.confirm(warning))
      void action(
        '/admin/partner-memberships/phone',
        { userId: member.user_id, outletId: member.outlet_id, phone, link, confirmed: true },
        link
          ? 'Partner can sign in by mobile or email.'
          : 'Mobile sign-in removed. Email sign-in remains available.',
      );
  }
  async function refresh() {
    const [o, i, m] = await Promise.all([
      api('/admin/partner-outlets'),
      api('/admin/partner-invitations'),
      api('/admin/partner-memberships'),
    ]);
    setOutlets(o);
    setInvites(i);
    setMembers(m);
  }
  useEffect(() => {
    refresh().catch((e) => setError(e.message));
  }, []);
  async function action(path: string, body: unknown, message: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await api(path, body);
      await refresh();
      setStatus(message);
      setFocus(null);
      setReason('');
      setInviting(false);
      setSelected([]);
      setEmail('');
      setName('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="teamDirectory">
      <div className="tableTools">
        <h2>Team access</h2>
        <button
          onClick={() => {
            setError('');
            setInviting(true);
          }}
        >
          Invite team member
        </button>
      </div>
      {inviting && (
        <Modal title="Invite a partner team member" busy={busy} close={() => setInviting(false)}>
          <p>
            Only the selected branches become accessible after the recipient verifies their email. Invitations
            expire after 48 hours.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void action(
                '/admin/partner-invitations',
                { email, name, outletIds: selected },
                `Invitation queued for ${email}`,
              );
            }}
          >
            <label>
              Partner member name
              <input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label>
              Invitation email
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <fieldset>
              <legend>Assigned branches</legend>
              {outlets
                .filter((o) => o.active)
                .map((o) => (
                  <label className="check" key={o.id}>
                    <input
                      type="checkbox"
                      checked={selected.includes(o.id)}
                      onChange={(e) =>
                        setSelected(
                          e.target.checked ? [...selected, o.id] : selected.filter((id) => id !== o.id),
                        )
                      }
                    />
                    <span>
                      {o.partner_name} · {o.name}
                    </span>
                  </label>
                ))}
            </fieldset>
            <button disabled={busy || !selected.length}>Invite member</button>
          </form>
          {error && <p role="alert">{error}</p>}
        </Modal>
      )}
      <h3>Invitations</h3>
      <AdminTable
        title="Invitations"
        columns={['Name', 'Email', 'Expires', 'Status'].map((label) => ({ label }))}
        rows={invites}
        cells={(i) => [i.name, i.email, date(i.expires_at), <Status value={i.state} />]}
        select={(i) => {
          setReason('');
          setFocus({ ...i, invite: true });
        }}
      />
      <h3>Branch access</h3>
      <AdminTable
        title="Branch access"
        columns={['Name', 'Email', 'Partner', 'Branch'].map((label) => ({ label }))}
        rows={members.map((m) => ({ ...m, id: m.user_id + m.outlet_id }))}
        cells={(m) => [m.name, m.email, m.partner_name, m.outlet_name]}
        select={(m) => {
          setReason('');
          setFocus(m);
        }}
      />

      {focus && (
        <Modal
          title={focus.invite ? 'Invitation details' : 'Branch access'}
          close={() => setFocus(null)}
          busy={busy}
        >
          {focus.invite && focus.state === 'pending' && (
            <>
              <button
                disabled={busy}
                onClick={() =>
                  action(
                    `/admin/partner-invitations/${focus.id}/resend`,
                    {},
                    `Invitation queued again for ${focus.email}`,
                  )
                }
              >
                Resend invitation
              </button>
              <button
                className="quiet"
                disabled={busy}
                onClick={async () => {
                  try {
                    const r = await api(`/admin/partner-invitations/${focus.id}/link`, {});
                    await navigator.clipboard.writeText(r.url);
                    setFocus(null);
                    setStatus('Invitation link copied.');
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }}
              >
                Copy invitation link
              </button>
            </>
          )}
          <Facts
            items={[
              ['Name', focus.name],
              ['Email', focus.email],
              focus.invite ? ['Status', focus.state] : ['Partner', focus.partner_name],
              focus.invite ? ['Expires', date(focus.expires_at, true)] : ['Branch', focus.outlet_name],
            ]}
          />
          {!focus.invite && (
            <div className="summary wrap">
              <h3>Partner sign-in</h3>
              <p>Email · {focus.email}</p>
              {focus.login_phones ? (
                focus.login_phones.split(',').map((phone) => (
                  <div key={phone}>
                    <p>Mobile · {phone}</p>
                    <button
                      type="button"
                      className="quiet"
                      disabled={busy}
                      onClick={() => loginPhone(focus, phone, false)}
                    >
                      Unlink {phone}
                    </button>
                  </div>
                ))
              ) : focus.shop_phone ? (
                <>
                  <p>Only link a personal number. It grants access to every branch assigned to this user.</p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => loginPhone(focus, focus.shop_phone!, true)}
                  >
                    Link {focus.shop_phone} for login
                  </button>
                </>
              ) : (
                <p>
                  No linked mobile. Sign in by email and verify a personal number in Profile → Phone sign-in
                  settings.
                </p>
              )}
            </div>
          )}
          {(!focus.invite || focus.state === 'pending') && (
            <>
              <label>
                Reason for access change
                <input value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} />
              </label>
              {!focus.invite && (
                <>
                  <p>
                    Business managers can rename this business and create branches. Existing branch access
                    stays scoped to assigned locations.
                  </p>
                  <button
                    disabled={busy || reason.trim().length < 3}
                    onClick={() =>
                      action(
                        '/admin/partner-memberships/manager',
                        {
                          userId: focus.user_id,
                          outletId: focus.outlet_id,
                          enabled: !focus.manages_business,
                          reason,
                        },
                        'Manager access updated.',
                      )
                    }
                  >
                    {focus.manages_business ? 'Revoke manager access' : 'Grant manager access'}
                  </button>
                </>
              )}
              {focus.invite ? (
                <button
                  disabled={busy || reason.length < 3}
                  onClick={() =>
                    action(`/admin/partner-invitations/${focus.id}/revoke`, { reason }, 'Invitation revoked.')
                  }
                >
                  Revoke invitation
                </button>
              ) : (
                <button
                  disabled={busy || reason.length < 3}
                  onClick={() =>
                    action(
                      '/admin/partner-memberships/remove',
                      { userId: focus.user_id, outletId: focus.outlet_id, reason },
                      'Branch access removed and sessions revoked.',
                    )
                  }
                >
                  Remove branch access
                </button>
              )}
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </Modal>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <p role="status">{status}</p>
    </div>
  );
}
