import { PartnerQueue } from './PartnerQueue';
import { ReceiptPanel } from './ReceiptPanel';
import { VisitHistory } from './VisitHistory';
import { OutletManagement } from './OutletManagement';
import { BranchPicker, type Branch } from './BranchPicker';
import { PhoneSettings } from './PhoneSettings';
import { Admin } from './Admin';
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import './campaign.css';
import './partner.css';
import { Inbox, BookOpen, Store, UserRound, LogOut } from 'lucide-react';
import { Logo, Copyright } from './Brand';
type Voucher = {
  pos_code: string;
  id: string;
  source: string;
  percent_bps: number | null;
  description: string;
  has_banner: boolean;
  offer: string;
  face_poisha: number;
  expires_at: string;
  state: string;
  code: string;
  invoice_number: string;
  terms: string;
  outlets: Branch[];
};
const money = (n: number) =>
  new Intl.NumberFormat('en-BD', { style: 'currency', currency: 'BDT' }).format(n / 100);
const date = (value: string) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
import { Staff } from './Staff';
let csrf = '';
async function api(path: string, body?: unknown) {
  const response = await fetch(`/api${path}`, {
    method: body ? 'POST' : 'GET',
    headers:
      body instanceof FormData
        ? { 'X-CSRF-Token': csrf }
        : body
          ? { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf }
          : {},
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.message ?? 'Unable to complete this request.');
  return data;
}
const customerPages = [
  ['vouchers', 'Vouchers'],
  ['redemptions', 'Redemptions'],
  ['profile', 'Profile'],
];
const partnerIcons: Record<string, typeof Inbox> = {
  'pending-requests': Inbox,
  'partner-statement': BookOpen,
  'branch-management': Store,
  profile: UserRound,
};
const partnerPages = [
  ['pending-requests', 'Pending redemptions'],
  ['partner-statement', 'Statement'],
  ['branch-management', 'Branches'],
  ['profile', 'Profile'],
];
function App() {
  const [fragment, setFragment] = useState(() => location.hash.slice(1));
  useEffect(() => {
    const change = () => {
      setFragment(location.hash.slice(1));
      setSuccess(null);
      setSelected(null);
      setIntent(null);
    };
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);
  const [user, setUser] = useState<{
      id: string;
      name: string;
      role: string;
      superUser?: boolean;
      staffAccess?: boolean;
      directoryOnly?: boolean;
      email: string;
      invoicePhone?: string;
      localInbox: boolean;
    } | null>(null),
    [loading, setLoading] = useState(true),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [testOtpOnly, setTestOtpOnly] = useState(false);
  const [localAdmin, setLocalAdmin] = useState(false);
  const [email, setEmail] = useState(''),
    [challenge, setChallenge] = useState(''),
    [code, setCode] = useState(''),
    [mfaCode, setMfaCode] = useState(''),
    [loginMethod, setLoginMethod] = useState<'email' | 'phone'>('email');
  const [vouchers, setVouchers] = useState<Voucher[]>([]),
    [selected, setSelected] = useState<Voucher | null>(null);
  const [outlet, setOutlet] = useState(''),
    [bill, setBill] = useState(''),
    [ack, setAck] = useState(false),
    [intent, setIntent] = useState<{
      id: string;
      key: string;
      pos_code: string;
      customer_phone: string;
      phone_verified: boolean;
      expiresAt: string;
      sms: string;
      totals: { bill: number; partnerPayable: number; customerPays: number };
    } | null>(null),
    [pin, setPin] = useState(''),
    [success, setSuccess] = useState<import('./AdminShared').RedemptionResult | null>(null);
  useEffect(() => {
    if (!intent || success || user?.role !== 'customer') return;
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    const intentId = intent.id;
    async function check() {
      try {
        const result = await api(`/intents/${intentId}`);
        if (active && result.redemption_id) {
          const visit = await api(`/history/${result.redemption_id}/receipt-link`);
          const updated = await api('/vouchers');
          if (active) {
            setSuccess(visit);
            setVouchers(updated);
          }
          return;
        }
      } catch {
        /* A temporary connection failure can be retried. */
      }
      if (active) timer = setTimeout(check, 4000);
    }
    timer = setTimeout(check, 4000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [intent, success, user?.role]);
  async function refresh() {
    const session = await api('/me');
    csrf = session.csrf;
    setUser(session.user);
    setVouchers(await api('/vouchers'));
    const id = new URLSearchParams(location.search).get('receipt');
    if (id && session.user.role !== 'admin') {
      try {
        setSuccess(await api(`/history/${encodeURIComponent(id)}/receipt-link`));
        window.history.replaceState(null, '', session.user.role === 'partner' ? '/partner' : '/');
      } catch (e) {
        setError((e as Error).message);
      }
    }
  }
  useEffect(() => {
    const options = api('/auth/local-admin')
      .then((result) => setLocalAdmin(result.enabled === true))
      .catch(() => {});
    void Promise.allSettled([options, refresh()]).then(() => setLoading(false));
  }, []);
  const pages =
    user?.role === 'partner'
      ? user.directoryOnly
        ? partnerPages.filter(([key]) => key !== 'branch-management' && key !== 'profile')
        : partnerPages
      : customerPages;
  const section = pages.find(([key]) => key === fragment)?.[0] ?? pages[0][0];
  const [legacy, setLegacy] = useState(false);
  const owner = location.pathname === '/superass',
    partner = location.pathname === '/partner' || location.pathname.startsWith('/invite/');
  const staff = location.pathname === '/staff';
  const demoEmail = 'admin@example.test';
  const showDemo =
    staff && localAdmin && !challenge && loginMethod === 'email' && !location.pathname.startsWith('/invite/');
  const demoSelected = showDemo && email.trim().toLowerCase() === demoEmail;
  async function enterDemo() {
    await api('/auth/local-admin', { email: demoEmail });
    window.history.replaceState(null, '', '/staff');
    setEmail('');
    setCode('');
    setMfaCode('');
    await refresh();
  }
  async function act(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (user?.role !== 'customer' || intent) return;
    let active = true;
    async function sync() {
      if (document.hidden) return;
      try {
        const next: Voucher[] = await api('/vouchers');
        if (active) {
          setVouchers(next);
          setSelected((old) => (old ? (next.find((v) => v.id === old.id) ?? null) : null));
        }
      } catch {
        /* The next refresh retries. */
      }
    }
    window.addEventListener('focus', sync);
    const timer = setInterval(sync, 15000);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener('focus', sync);
    };
  }, [user?.id, intent]);
  function select(v: Voucher) {
    setSelected(v);
    const branch = location.pathname.startsWith('/r/') ? decodeURIComponent(location.pathname.slice(3)) : '';
    setOutlet(
      v.outlets.find((o) => o.code === branch || o.legacy_code === branch || o.numeric_code === branch)?.id ??
        '',
    );
    setBill('');
    setAck(false);
    setIntent(null);
    setPin('');
    setSuccess(null);
  }
  const preview = Math.round(Number(bill) * 100);
  const covered = selected
    ? Math.min(Math.floor((preview * (selected.percent_bps ?? 10000)) / 10000), Number(selected.face_poisha))
    : 0;
  async function signOut() {
    await api('/logout', {});
    history.replaceState(
      null,
      '',
      user?.role === 'customer'
        ? '/'
        : user?.superUser
          ? '/superass'
          : user?.role === 'partner'
            ? '/partner'
            : '/staff',
    );
    setLegacy(false);
    setFragment('');
    setUser(null);
    setChallenge('');
    setEmail('');
    setCode('');
    setMfaCode('');
    setIntent(null);
    setSelected(null);
    setSuccess(null);
    setLoginMethod('email');
    setPin('');
  }
  if (user?.role === 'admin')
    return (
      <Admin localInbox={user.localInbox} api={api} user={user} error={error} logout={() => act(signOut)} />
    );
  const isPartner = user?.role === 'partner';
  return (
    <div
      className={
        !user ? 'campaignShell signInPage' : isPartner ? 'campaignShell partnerShell' : 'campaignShell'
      }
    >
      <header>
        <a href={isPartner ? '#pending-requests' : '/'}>
          <Logo />
          {isPartner && <span className="portalName">Partner portal</span>}
        </a>
        <div className="headerActions">
          {isPartner && user.name !== 'Partner' && <span className="operatorName">{user.name}</span>}
          {user && (
            <button className="quiet" disabled={busy} onClick={() => act(signOut)}>
              {isPartner && <LogOut size={16} aria-hidden="true" />} Sign out
            </button>
          )}
        </div>
      </header>
      {isPartner && (
        <nav className="partnerNav" aria-label="Workspace sections">
          <div>
            {pages.map(([key, label]) => {
              const Icon = partnerIcons[key];
              return (
                <a
                  key={key}
                  href={`#${key}`}
                  aria-label={label}
                  aria-current={section === key ? 'page' : undefined}
                  onClick={() => {
                    setSuccess(null);
                    setError('');
                  }}
                >
                  <Icon aria-hidden="true" size={18} strokeWidth={1.8} />
                  {key === 'pending-requests' ? 'Redemptions' : label}
                </a>
              );
            })}
          </div>
        </nav>
      )}
      <main
        className={
          user?.role === 'customer' ? 'customerHome' : user?.role === 'partner' ? 'partnerHome' : undefined
        }
      >
        {error && (
          <div className="error" role="alert">
            {error}
          </div>
        )}
        {loading ? (
          <p role="status">Loading your workspace…</p>
        ) : !user && (owner || (staff && !legacy)) ? (
          <div className="welcome">
            <div>
              <p className="eyebrow">CAMPAIGN MANAGEMENT</p>
              <h1>Coffee &amp; Food vouchers</h1>
            </div>
            <Staff
              api={api}
              owner={owner}
              done={refresh}
              legacy={staff ? () => setLegacy(true) : undefined}
            />
          </div>
        ) : !user ? (
          <div className="welcome">
            <div>
              <p className="eyebrow">COFFEE & FOOD CAMPAIGN</p>
              <h1>Coffee &amp; Food vouchers</h1>
              <p className="intro">
                {staff || partner
                  ? 'Sign in to manage your branch or campaign.'
                  : 'Sign in to use your voucher at a participating branch.'}
              </p>
            </div>
            <section className="login">
              <h2>{partner ? 'Partner sign-in' : staff ? 'Administrator sign-in' : 'Find your vouchers'}</h2>
              <p>
                {partner
                  ? location.pathname.startsWith('/invite/')
                    ? 'Use your invitation email.'
                    : 'Use your partner or branch email, registered mobile number, or verified shop number.'
                  : staff
                    ? 'Use your registered account.'
                    : 'Use your invoice email or verified mobile number.'}
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void act(async () => {
                    if (demoSelected) return enterDemo();
                    if (!challenge) {
                      const result = await api('/auth/request', {
                        contact: email,
                        ...(partner ? { portal: 'partner' } : {}),
                        ...(location.pathname.startsWith('/invite/')
                          ? { invitationToken: location.pathname.slice(8) }
                          : {}),
                      });
                      setTestOtpOnly(result.testOtpOnly === true);
                      setChallenge(result.challengeId);
                    } else {
                      await api('/auth/verify', { challengeId: challenge, code, mfaCode });
                      if (location.pathname.startsWith('/invite/'))
                        window.history.replaceState(null, '', '/partner');
                      await refresh();
                    }
                  });
                }}
              >
                <label>
                  Sign-in method
                  <select
                    disabled={!!challenge || location.pathname.startsWith('/invite/')}
                    value={loginMethod}
                    onChange={(e) => {
                      setLoginMethod(e.target.value as 'email' | 'phone');
                      setEmail('');
                    }}
                  >
                    <option value="email">Email address</option>
                    <option value="phone">Verified Mobile number</option>
                  </select>
                </label>
                <label>
                  {loginMethod === 'email' ? 'Email address' : 'Verified Mobile number'}
                  <input
                    type={loginMethod === 'email' ? 'email' : 'tel'}
                    autoComplete={loginMethod === 'email' ? 'email' : 'tel'}
                    required
                    value={email}
                    disabled={!!challenge}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </label>
                {challenge && (
                  <>
                    <label>
                      Verification code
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
                    {staff && !testOtpOnly && (
                      <label>
                        Authenticator code (administrators only)
                        <input
                          inputMode="numeric"
                          autoComplete="off"
                          maxLength={6}
                          value={mfaCode}
                          onChange={(e) => setMfaCode(e.target.value)}
                        />
                      </label>
                    )}
                    <p className="hint">
                      Codes expire in five minutes.{' '}
                      {loginMethod === 'phone'
                        ? partner
                          ? 'No SMS? Check that the number belongs to an active branch or try your partner email.'
                          : 'If no SMS arrives, sign in by email and open Phone sign-in settings to verify your number.'
                        : 'Check your inbox and spam folder.'}
                    </p>
                  </>
                )}
                <button disabled={busy}>
                  {busy
                    ? 'Please wait…'
                    : challenge
                      ? 'Verify & continue'
                      : demoSelected
                        ? 'Sign in as demo admin'
                        : 'Send verification code'}
                </button>
                {challenge && (
                  <button
                    type="button"
                    className="quiet"
                    onClick={() => {
                      setChallenge('');
                      setCode('');
                    }}
                  >
                    Change sign-in details
                  </button>
                )}
              </form>
              {showDemo && (
                <div className="demoLogin">
                  <p className="hint">Local development · No codes required for {demoEmail}</p>
                  {!demoSelected && (
                    <button className="quiet" type="button" disabled={busy} onClick={() => act(enterDemo)}>
                      Sign in as demo admin
                    </button>
                  )}
                </div>
              )}
            </section>
          </div>
        ) : (
          <>
            {!isPartner && (
              <>
                <p className="eyebrow">Customer dashboard</p>
                <h1 className="dashboardTitle">Hello, {user.name.split(' ')[0]}.</h1>
              </>
            )}
            {!isPartner && !success && !selected && (
              <nav className="workspaceNav" aria-label="Workspace sections">
                {pages.map(([key, label]) => (
                  <a key={key} href={`#${key}`} aria-current={section === key ? 'page' : undefined}>
                    {label}
                  </a>
                ))}
              </nav>
            )}
            {success ? (
              <section className="billReceipt">
                <h2>Redemption receipt</h2>
                <p>
                  {user.role === 'partner'
                    ? 'Enter this voucher code on the POS receipt.'
                    : 'Keep this code to match your voucher to the shop receipt.'}
                </p>
                <div className="receiptCode">
                  <small>POS receipt voucher code</small>
                  <strong className="posCode">{success.pos_code}</strong>
                </div>
                <dl className="billLines">
                  <dt>Reference</dt>
                  <dd className="wrap">{success.reference}</dd>
                  <dt>Bill</dt>
                  <dd>{money(Number(success.bill_poisha))}</dd>
                  <dt>Voucher discount</dt>
                  <dd>{money(Number(success.discount_poisha))}</dd>
                  <dt>Unused value forfeited</dt>
                  <dd>{money(Number(success.forfeited_poisha))}</dd>
                  <dt className="billTotal">Customer pays</dt>
                  <dd className="billTotal">{money(Number(success.due_poisha))}</dd>
                </dl>
                <ReceiptPanel key={success.id} id={success.id} csrf={csrf} api={api} />
                <button
                  className="quiet"
                  onClick={() => {
                    setSuccess(null);
                    setSelected(null);
                  }}
                >
                  Back to dashboard
                </button>
              </section>
            ) : selected ? (
              <section className="redeemPanel">
                <button
                  className="quiet"
                  onClick={() => {
                    setSelected(null);
                    setIntent(null);
                  }}
                >
                  ← All vouchers
                </button>
                <p className="redeemStep">
                  {intent ? '2 of 2 · Cashier approval' : '1 of 2 · Branch and bill'}
                </p>
                <h2>{selected.offer}</h2>
                <p>
                  Invoice {selected.invoice_number} · Expires {date(selected.expires_at)} (Bangladesh)
                </p>
                {!intent ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void act(async () => {
                        const value = await api('/intents', {
                          voucherId: selected.id,
                          outletId: outlet,
                          bill,
                          acknowledged: ack,
                        });
                        setIntent({ ...value, key: crypto.randomUUID() });
                      });
                    }}
                  >
                    <BranchPicker
                      branches={selected.outlets}
                      value={outlet}
                      onChange={(id) => {
                        setOutlet(id);
                        setAck(false);
                      }}
                    />
                    <h3>Your bill</h3>
                    <label>
                      Total Payable Amount (BDT)
                      <input
                        inputMode="decimal"
                        required
                        pattern="[0-9]+(\.[0-9]{1,2})?"
                        value={bill}
                        onChange={(e) => {
                          setBill(e.target.value);
                          setAck(false);
                        }}
                        placeholder="400.00"
                      />
                    </label>
                    {Number.isFinite(preview) && preview > 0 && (
                      <div className="summary">
                        <p>
                          Voucher discount <strong>{money(covered)}</strong>
                        </p>
                        <p>
                          You pay <strong>{money(preview - covered)}</strong>
                        </p>
                        <p>
                          Unused value forfeited{' '}
                          <strong>{money(Number(selected.face_poisha) - covered)}</strong>
                        </p>
                        <small>Final amounts are verified by the server.</small>
                      </div>
                    )}
                    <label className="check">
                      <input
                        type="checkbox"
                        required
                        checked={ack}
                        onChange={(e) => setAck(e.target.checked)}
                      />
                      <span>
                        {selected.source === 'manual' && selected.invoice_number.startsWith('TEST:')
                          ? `Test grant ${selected.invoice_number}.`
                          : `I understand and agree that once this voucher is redeemed, hosting.com invoice ${selected.invoice_number} will become non-refundable.`}{' '}
                        I also understand that this voucher can only be used once, and any unused balance will
                        be forfeited.
                      </span>
                    </label>
                    <p className="hint">
                      The selected branch receives your name, phone number when available, voucher code and
                      discount to verify this request.
                    </p>
                    <button disabled={busy || !ack || !outlet}>Review with cashier</button>
                  </form>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void act(async () => {
                        setSuccess(
                          await api(`/intents/${intent.id}/confirm`, { idempotencyKey: intent.key, pin }),
                        );
                        await refresh();
                      });
                    }}
                  >
                    <div className="approvalReceipt">
                      <h3>Cashier confirmation</h3>
                      <dl>
                        <div>
                          <dt>Bill total</dt>
                          <dd>{money(intent.totals.bill)}</dd>
                        </div>
                        <div>
                          <dt>Voucher discount</dt>
                          <dd>− {money(intent.totals.partnerPayable)}</dd>
                        </div>
                        <div>
                          <dt>Customer pays</dt>
                          <dd>{money(intent.totals.customerPays)}</dd>
                        </div>
                      </dl>
                    </div>
                    <div className="approvalRef">
                      <h3>POS voucher code</h3>
                      <p>Show this code to the cashier. Your receipt will open here after approval.</p>
                      <code>{intent.pos_code}</code>
                      {intent.customer_phone && (
                        <small>
                          {intent.customer_phone} ·{' '}
                          {intent.phone_verified ? 'Verified customer phone' : 'Invoice phone · unverified'}
                        </small>
                      )}
                      <div className="approvalMeta">
                        <span>
                          Valid until <strong>{date(intent.expiresAt)} · Dhaka</strong>
                        </span>
                        <span>
                          Shop SMS <strong>{intent.sms}</strong>
                        </span>
                      </div>
                    </div>
                    <div className="pinEntry">
                      <h3>Approve at the counter</h3>
                      <label>
                        Cashier branch PIN
                        <input
                          type="password"
                          autoComplete="off"
                          required
                          value={pin}
                          onChange={(e) => setPin(e.target.value)}
                        />
                      </label>
                      <p className="hint">
                        Cashiers: customer devices can capture PINs. Use your partner dashboard when possible.
                      </p>
                      <button disabled={busy}>Confirm single-use redemption</button>
                      <button
                        className="quiet"
                        type="button"
                        onClick={() => {
                          setIntent(null);
                          setAck(false);
                          setPin('');
                        }}
                      >
                        Change bill or branch
                      </button>
                    </div>
                  </form>
                )}
              </section>
            ) : (
              <>
                {section === 'pending-requests' && <PartnerQueue api={api} onApproved={setSuccess} />}
                {section === 'vouchers' && (
                  <>
                    <h2>Your vouchers</h2>
                    <div className="cards">
                      {vouchers.map((v) => {
                        const state =
                          v.state === 'available' && new Date(v.expires_at) <= new Date()
                            ? 'expired'
                            : v.state;
                        const label = state.charAt(0).toUpperCase() + state.slice(1);
                        return (
                          <article className="coupon" key={v.id}>
                            <div className="couponFace">
                              <div className="couponBrand">
                                <Logo />
                                <span>{label}</span>
                              </div>
                              <p>Coffee &amp; Food voucher</p>
                              <h3>
                                {v.percent_bps ? `${v.percent_bps / 100}% off, up to ` : ''}
                                {money(Number(v.face_poisha))}
                              </h3>
                              <div>{v.offer}</div>
                            </div>
                            <div className="couponStub">
                              <p>Valid until {date(v.expires_at)} · Dhaka</p>
                              <details>
                                <summary>Voucher details</summary>
                                <p>
                                  Coupon code
                                  <br />
                                  <code>{v.pos_code}</code>
                                  {v.code !== v.pos_code && <small> · Original code {v.code}</small>}
                                </p>
                                <p>Invoice {v.invoice_number}</p>
                                {!!Number(v.has_banner) && (
                                  <img alt="" src={`/api/vouchers/${v.id}/banner`} />
                                )}
                                <p>{v.description}</p>
                                <p>{v.terms}</p>
                              </details>
                              <button disabled={state !== 'available'} onClick={() => select(v)}>
                                {state === 'available' ? 'Redeem' : label}
                              </button>
                            </div>
                          </article>
                        );
                      })}
                      {!vouchers.length && (
                        <p>No vouchers yet. Eligible invoices will appear here once issued.</p>
                      )}
                    </div>
                  </>
                )}
                {(section === 'partner-statement' || section === 'redemptions') && (
                  <VisitHistory csrf={csrf} api={api} role={user.role} onOpen={setSuccess} />
                )}
                {section === 'branch-management' && <OutletManagement api={api} />}
                {section === 'profile' && <PhoneSettings api={api} profile={user} />}
              </>
            )}
          </>
        )}
      </main>
      <Copyright />
    </div>
  );
}
createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
