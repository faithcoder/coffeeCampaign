import { useEffect, useState } from 'react';
import type { Api } from './AdminShared';
export function Staff({
  api,
  owner = false,
  create = false,
  done,
  legacy,
}: {
  api: Api;
  owner?: boolean;
  create?: boolean;
  done?: () => Promise<void>;
  legacy?: () => void;
}) {
  const [revision, refresh] = useState(0);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  return (
    <section className={create ? 'adminDirectory' : 'login'}>
      {create ? (
        <div className="directoryTop">
          <div>
            <h2>Administrators</h2>
            <p>
              Administrators sign in at /staff with full dashboard access. Manage partner accounts in Partners
              → Team access.
            </p>
          </div>
          <button
            type="button"
            aria-expanded={adding}
            onClick={() => {
              setAdding(!adding);
              setMessage('');
            }}
          >
            {adding ? 'Cancel' : 'Add user'}
          </button>
        </div>
      ) : (
        <h2>{owner ? 'Super admin sign-in' : 'Administrator sign-in'}</h2>
      )}
      {(!create || adding) && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            const form = e.currentTarget,
              fields = Object.fromEntries(new FormData(form));
            setBusy(true);
            setMessage('');
            try {
              if (create) {
                await api('/admin/users', fields);
                form.reset();
                setAdding(false);
                refresh((n) => n + 1);
                setMessage(`Administrator added for ${fields.email}`);
                return;
              }
              await api('/auth/password', { ...fields, superLogin: owner });
              await done?.();
            } catch (e) {
              setMessage((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Email
            <input name="email" type="email" required autoComplete="username" maxLength={254} />
          </label>
          <label>
            {create ? 'Initial password' : 'Password'}
            <input
              name="password"
              type="password"
              minLength={12}
              maxLength={128}
              required
              autoComplete={create ? 'new-password' : 'current-password'}
            />
          </label>
          {create && <small>Use at least 12 characters.</small>}
          <button disabled={busy}>{busy ? 'Please wait…' : create ? 'Add administrator' : 'Sign in'}</button>
          {legacy && (
            <button type="button" className="quiet" onClick={legacy}>
              Use a verification code
            </button>
          )}
        </form>
      )}
      <p role="status">{message}</p>
      {create && <Directory api={api} revision={revision} />}
    </section>
  );
}
type Member = {
  id: string;
  email: string;
  has_password: number;
  owner: boolean;
  canManage: boolean;
  canReset: boolean;
};
function Directory({ api, revision }: { api: Api; revision: number }) {
  const [account, setAccount] = useState('');
  const [reload, setReload] = useState(0);
  const [search, setSearch] = useState(''),
    [loading, setLoading] = useState(true);
  const [action, setAction] = useState<'email' | 'remove' | 'password'>('password');
  function start(user: Member, next: typeof action) {
    setMessage('');
    setAction(next);
    setTarget(user);
  }
  const [users, setUsers] = useState<Member[]>([]),
    [target, setTarget] = useState<Member>(),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    let current = true;
    setLoading(true);
    setSearch('');
    setAccount('');
    setTarget(undefined);
    api('/admin/users')
      .then((list) => {
        if (current) setUsers(list);
      })
      .catch((e) => {
        if (current) setMessage(e.message);
      })
      .finally(() => {
        if (current) setLoading(false);
      });
    return () => {
      current = false;
    };
  }, [api, revision, reload]);
  const filtered = users.filter((u) => u.email.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <div className="staffList">
      <button
        type="button"
        className="quiet"
        disabled={loading || busy}
        onClick={() => {
          setMessage('');
          setReload((n) => n + 1);
        }}
      >
        Refresh list
      </button>
      <div className="directorySearch">
        <input
          type="search"
          aria-label="Search administrators"
          placeholder="Search by email"
          disabled={busy}
          value={search}
          onChange={(e) => {
            setTarget(undefined);
            setSearch(e.target.value);
            setAccount('');
            setMessage('');
          }}
        />
        <span>{loading ? 'Loading…' : `${filtered.length} of ${users.length} accounts`}</span>
      </div>
      {!loading && !filtered.length && (
        <>
          <p>No matching administrators.</p>
          {search.includes('@') && (
            <button
              type="button"
              className="quiet"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setMessage('');
                setAccount('');
                try {
                  const result = await api('/admin/users/lookup', { email: search.trim() });
                  setAccount(result.role);
                } catch (e) {
                  setMessage((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Check account type
            </button>
          )}
          {account && (
            <p role="status">
              {account === 'partner' ? (
                <>
                  Partner account. Sign in with a code at <a href="/partner">Partner sign-in</a>. Manage
                  linked numbers in <a href="#partners/team">Team access</a>. Partners have no staff password.
                </>
              ) : account === 'customer' ? (
                <>
                  Customer account. Sign in by code on the <a href="/">homepage</a>. Manage this account under{' '}
                  <a href="#customers">Customers</a>.
                </>
              ) : account === 'invited' ? (
                <>
                  Pending partner invitation. Review it in <a href="#partners/team">Team access</a>.
                </>
              ) : account === 'admin' ? (
                'Administrator found. Refresh the list to manage access.'
              ) : (
                'No registered account or active invitation for this address.'
              )}
            </p>
          )}
        </>
      )}
      {filtered.map((u) => (
        <div key={u.id} className="history memberRecord">
          <div>
            <strong>{u.email}</strong>
            <small>
              {u.owner ? 'Super admin' : 'Administrator'} ·{' '}
              {u.has_password ? 'Password set' : 'Verification code login'}
              {!u.canManage && (u.owner ? ' · Protected' : ' · Your account')}
            </small>
          </div>
          <div className="memberActions">
            {u.canManage && (
              <button className="quiet" disabled={busy} onClick={() => start(u, 'email')}>
                Edit email
              </button>
            )}
            {u.canReset && (
              <button className="quiet" disabled={busy} onClick={() => start(u, 'password')}>
                {u.has_password ? 'Reset password' : 'Set password'}
              </button>
            )}
            {u.canManage && (
              <button
                className="quiet"
                style={{ color: '#ab2635' }}
                disabled={busy}
                onClick={() => start(u, 'remove')}
              >
                Remove
              </button>
            )}
          </div>
          {target?.id === u.id && action !== 'password' && (
            <form
              key={action}
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                const email = String(new FormData(e.currentTarget).get('email') ?? '')
                  .trim()
                  .toLowerCase();
                setBusy(true);
                setMessage('');
                try {
                  await api(`/admin/users/${u.id}/manage`, {
                    action,
                    previous: target.email,
                    ...(action === 'remove' ? { confirmed: true } : { email }),
                  });
                  setUsers((list) =>
                    action === 'remove'
                      ? list.filter((item) => item.id !== u.id)
                      : list.map((item) => (item.id === u.id ? { ...item, email } : item)),
                  );
                  setTarget(undefined);
                  setMessage(
                    action === 'remove' ? `Removed ${u.email}.` : `Sign-in email changed to ${email}.`,
                  );
                } catch (e) {
                  setMessage((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {action === 'email' ? (
                <>
                  <label>
                    New sign-in email
                    <input name="email" type="email" required maxLength={254} defaultValue={u.email} />
                  </label>
                  <p>Saving signs this administrator out on all devices.</p>
                </>
              ) : (
                <p>
                  Remove <strong>{u.email}</strong>? This ends all sessions and revokes access. Audit history
                  is preserved.
                </p>
              )}
              <button disabled={busy} style={action === 'remove' ? { background: '#ab2635' } : undefined}>
                {action === 'remove' ? 'Confirm removal' : 'Save email'}
              </button>
              <button type="button" className="quiet" disabled={busy} onClick={() => setTarget(undefined)}>
                Cancel
              </button>
            </form>
          )}
          {target?.id === u.id && action === 'password' && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                const fields = new FormData(e.currentTarget),
                  password = fields.get('password');
                if (password !== fields.get('confirm')) {
                  setMessage('Passwords do not match.');
                  return;
                }
                setBusy(true);
                setMessage('');
                try {
                  const result = await api(`/admin/users/${u.id}/password`, {
                    password,
                    initial: !u.has_password,
                  });
                  if (result.signedOut) {
                    location.assign(u.owner ? '/superass' : '/staff');
                    return;
                  }
                  setTarget(undefined);
                  setMessage(`Password updated for ${u.email}. All sessions signed out.`);
                } catch (e) {
                  setMessage((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              <p>
                {u.has_password
                  ? 'Changing this password signs the user out on all devices.'
                  : 'This enables password sign-in at /staff and signs out all current sessions. Existing OTP access stays enabled.'}
              </p>
              <label>
                New password
                <input
                  type="password"
                  name="password"
                  required
                  minLength={12}
                  maxLength={128}
                  autoComplete="new-password"
                />
              </label>
              <label>
                Confirm password
                <input
                  type="password"
                  name="confirm"
                  required
                  minLength={12}
                  maxLength={128}
                  autoComplete="new-password"
                />
              </label>
              <button disabled={busy}>Save new password</button>
              <button type="button" className="quiet" disabled={busy} onClick={() => setTarget(undefined)}>
                Cancel
              </button>
            </form>
          )}
          {target?.id === u.id && message && <p role="alert">{message}</p>}
        </div>
      ))}
      {!target && <p role="status">{message}</p>}
    </div>
  );
}
