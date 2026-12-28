import { BranchLoginPhone } from './PartnerInvitations';
import { Logo } from './Brand';
import { Business } from './Business';
import { useEffect, useState } from 'react';
import type { Api } from './AdminShared';
export function OutletManagement({ api }: { api: Api }) {
  const [outlets, setOutlets] = useState<import('./AdminShared').BranchRecord[]>([]),
    [selected, setSelected] = useState(''),
    [error, setError] = useState('');
  async function refresh() {
    setOutlets(await api('/managed-outlets'));
  }
  useEffect(() => {
    refresh().catch((e) => setError(e.message));
  }, []);
  const outlet = outlets.find((o) => o.id === selected);
  return (
    <section className="outletManagement">
      <h2>Branch management</h2>
      <p>Manage only your assigned branches. PINs and verification codes are never included in a standee.</p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {outlets
        .filter(
          (o, i) =>
            o.manages_business &&
            outlets.findIndex((x) => x.manages_business && x.partner_id === o.partner_id) === i,
        )
        .map((o) => (
          <Business key={o.partner_id} api={api} partner={o} refresh={refresh} />
        ))}
      <label>
        Branch to manage
        <select value={selected} onChange={(e) => setSelected(e.target.value)}>
          <option value="">Choose a branch</option>
          {outlets.map((o) => (
            <option key={o.id} value={o.id}>
              {o.partner_name} · {o.name}
              {o.active ? '' : ' (inactive)'}
            </option>
          ))}
        </select>
      </label>
      {outlet && (
        <OutletEditor key={`${outlet.id}:${outlet.revision}`} outlet={outlet} api={api} refresh={refresh} />
      )}
    </section>
  );
}
export function OutletEditor({
  admin = false,
  outlet,
  api,
  refresh,
}: {
  admin?: boolean;
  outlet: import('./AdminShared').BranchRecord;
  api: Api;
  refresh: () => Promise<void>;
}) {
  const [name, setName] = useState(outlet.name),
    [address, setAddress] = useState(outlet.address),
    [active, setActive] = useState(!!outlet.active);
  const [pin, setPin] = useState(''),
    [phone, setPhone] = useState(''),
    [challenge, setChallenge] = useState(''),
    [code, setCode] = useState(''),
    [standee, setStandee] = useState<{
      active: boolean;
      address: string;
      code: string;
      name: string;
      partnerName: string;
      qr: string;
      url: string;
    } | null>(null),
    [error, setError] = useState(''),
    [status, setStatus] = useState(''),
    [busy, setBusy] = useState(false);
  async function action(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset className="outletEditor" disabled={busy}>
      <legend>Branch settings</legend>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void action(async () => {
            await api(`/managed-outlets/${outlet.id}`, { name, address, active, revision: outlet.revision });
            await refresh();
          });
        }}
      >
        <label>
          Branch name
          <input required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          Branch address
          <input required maxLength={500} value={address} onChange={(e) => setAddress(e.target.value)} />
        </label>
        <label className="check">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          <span>Accept voucher redemptions at this branch</span>
        </label>
        <button disabled={busy}>Save branch details</button>
      </form>
      <h3>Cashier PIN</h3>
      <p>
        {outlet.pin_configured
          ? 'A PIN is configured. Set a new PIN to rotate it.'
          : 'No PIN configured. Partner dashboard approval is still available.'}{' '}
        Customer devices can capture PINs; partner-side approval is safer.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void action(async () => {
            await api(`/managed-outlets/${outlet.id}/pin`, { pin });
            setPin('');
            await refresh();
          });
        }}
      >
        <label>
          New branch PIN
          <input
            type="password"
            autoComplete="new-password"
            required
            value={pin}
            onChange={(e) => setPin(e.target.value)}
          />
        </label>
        <button disabled={busy}>Rotate branch PIN</button>
      </form>
      <h3>Shop SMS contact</h3>
      <p>
        {outlet.phone_verified
          ? `Verified contact: ${outlet.phone}`
          : 'No verified shop contact. Informational redemption SMS is unavailable.'}
      </p>
      {admin && !!outlet.active && !!outlet.phone_verified ? (
        <BranchLoginPhone api={api} outletId={outlet.id} phone={outlet.phone} />
      ) : (
        <p>
          Shop verification enables alerts only.{' '}
          {admin
            ? 'Activate the branch and verify its number before linking a partner.'
            : 'To sign in with your own mobile, verify it separately in Profile → Phone sign-in settings.'}
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void action(async () => {
            if (!challenge) {
              const result = await api(`/managed-outlets/${outlet.id}/phone/request`, { phone });
              setChallenge(result.challengeId);
              setStatus(result.message);
            } else {
              await api(`/managed-outlets/${outlet.id}/phone/verify`, { challengeId: challenge, code });
              await refresh();
            }
          });
        }}
      >
        <label>
          New shop mobile number
          <input
            type="tel"
            required
            disabled={!!challenge}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </label>
        {challenge && (
          <label>
            Shop verification code
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
        )}
        <button disabled={busy}>{challenge ? 'Verify shop contact' : 'Send shop verification code'}</button>
        {challenge && (
          <button
            type="button"
            className="quiet"
            disabled={busy}
            onClick={() => {
              setChallenge('');
              setCode('');
            }}
          >
            Change shop number
          </button>
        )}
      </form>
      <h3>Counter standee</h3>
      <button
        disabled={busy}
        onClick={() => action(async () => setStandee(await api(`/managed-outlets/${outlet.id}/standee`)))}
      >
        Preview QR standee
      </button>
      {standee && (
        <>
          <div className="standee" aria-label="Branch QR standee">
            <Logo />
            <p className="eyebrow">TEST VOUCHERS</p>
            <h2>{standee.partnerName}</h2>
            <h3>{standee.name}</h3>
            <p>{standee.address}</p>
            <img src={standee.qr} width={280} height={280} alt={`Scan to select ${standee.name}`} />
            <p>Scan, sign in and select your voucher.</p>
            <strong>Branch code: {standee.code}</strong>
            <p className="wrap">
              <a href={standee.url}>{standee.url}</a>
            </p>
            <p>Confirm the branch name and address before redeeming. A QR code never approves a discount.</p>
            {!standee.active && <p>INACTIVE — redemptions are currently unavailable.</p>}
          </div>
          <button onClick={() => window.print()}>Print standee</button>
          <button className="quiet" onClick={() => setStandee(null)}>
            Close standee
          </button>
        </>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <p role="status">{status}</p>
    </fieldset>
  );
}
