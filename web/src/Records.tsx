import { IssueVoucher, type Issued } from './IssueVoucher';
import { PhotoPicker } from './Brand';
import { PartnerProfile } from './PartnerProfile';
import { useEffect, useState } from 'react';
import { AdminTable, Modal, Facts, Pager } from './AdminTable';
import { ArrowLeft, Plus, Search } from 'lucide-react';
import { type Api, clean, date, money, Status } from './AdminShared';
import { CampaignEditor } from './CampaignEditor';
import { PartnerSetup } from './PartnerSetup';
import { PartnerInvitations } from './PartnerInvitations';
import { PartnerBranches } from './PartnerBranches';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- This shared table indexes distinct admin projections by the selected section.
type Row = Record<string, any> & { id: string };
const columns: Record<string, string[]> = {
  Vouchers: ['Code', 'Customer', 'Invoice', 'Value', 'Expires', 'Status'],
  Campaigns: ['Campaign', 'Value', 'Validity', 'Status'],
  Customers: ['Customer', 'Email', 'Phone', 'Issued', 'Redeemed', 'Available'],
  Partners: ['Partner', 'Branches', 'Active branches', 'Added'],
  Requests: ['Invoice number', 'Customer name', 'Email', 'Phone number', 'Requested date', 'Status'],
  Receipts: ['Partner / Branch', 'Bill', 'Discount', 'Status'],
  Payouts: ['Partner', 'Allocated', 'Created', 'Status'],
  Audit: ['Activity', 'Performed by', 'Date & time', 'Record'],
};
function cells(page: string, r: Row) {
  switch (page) {
    case 'Vouchers':
      return [
        <strong>{r.code}</strong>,
        <>
          {r.name}
          <small>{r.email}</small>
        </>,
        r.invoice_number,
        (r.percent_bps ? `${r.percent_bps / 100}% ≤ ` : '') + money(r.face_poisha),
        date(r.expires_at),
        <Status value={r.state} />,
      ];
    case 'Campaigns':
      return [
        <>
          {r.name}
          <small>{r.offer}</small>
        </>,
        (r.percent_bps ? `${r.percent_bps / 100}% ≤ ` : '') + money(r.face_poisha),
        `${r.validity_days} days`,
        <Status value={r.state} />,
      ];
    case 'Customers':
      return [r.name, r.email, r.phone || '—', r.vouchers, r.redeemed, r.available];
    case 'Partners':
      return [r.name, r.branches, r.active, date(r.created_at)];
    case 'Requests':
      return [
        r.invoice_number,
        r.customer_name || '—',
        r.email_key,
        r.phone_unverified || '—',
        date(r.created_at),
        <Status value={r.state} />,
      ];
    case 'Receipts':
      return [
        <>
          {r.partner}
          <small>
            {r.branch} · {r.reference.slice(-8)}
          </small>
        </>,
        money(+r.bill_bdt * 100),
        money(+r.discount_bdt * 100),
        <Status value={r.status} />,
      ];
    case 'Payouts':
      return [
        <>
          {r.partner}
          <small>Batch {r.id.slice(0, 8)}</small>
        </>,
        money(+r.allocated_bdt * 100),
        date(r.created_at),
        <Status value={r.state} />,
      ];
    default:
      return [
        clean(r.action),
        r.actor_id ? (
          <>
            <strong>{r.actor || r.actor_email || r.actor_id}</strong>
            <small>
              {clean(r.detail?.actorRole || r.actor_role || 'user')} · {r.actor_email || r.actor_id}
            </small>
          </>
        ) : (
          'System'
        ),
        date(r.created_at, true),
        r.entity_id.slice(0, 8),
      ];
  }
}
function CustomerHistory({ id, api }: { id: string; api: Api }) {
  const [page, setPage] = useState(1),
    [rows, setRows] = useState<Row[]>([]),
    [total, setTotal] = useState(0),
    [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setError('');
    setRows([]);
    api(`/admin/list/vouchers?customer=${id}&page=${page}`)
      .then((data) => {
        if (active) {
          setRows(data.items);
          setTotal(data.total);
        }
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [page, id, api]);
  return (
    <div className="customerHistory">
      <h4>Voucher history</h4>
      {error && <p role="alert">{error}</p>}
      {rows.map((v) => (
        <a key={v.id} href={`#vouchers/${v.id}`}>
          <strong>{v.code}</strong>
          <span>{date(v.created_at)}</span>
          <Status value={v.state} />
        </a>
      ))}
      <Pager page={page} size={10} total={total} onPage={setPage} />
    </div>
  );
}
export function Records({
  superUser,
  page,
  api,
  create,
  changed,
}: {
  page: string;
  api: Api;
  superUser: boolean;
  create: boolean;
  changed: () => void;
}) {
  const [data, setData] = useState<Row[]>([]),
    [eligible, setEligible] = useState<Row[]>([]),
    [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [note, setNote] = useState('');
  const readTab = () =>
    location.hash.match(/^#partners\/([0-9a-f-]{36})$/i)?.[1] ??
    (location.hash === '#outlets' || location.hash === '#partners/branches'
      ? 'Branches'
      : location.hash === '#partners/team'
        ? 'Team access'
        : 'Directory');
  const [tab, setTab] = useState(readTab),
    [setup, setSetup] = useState(false),
    [partnerNotice, setPartnerNotice] = useState('');
  useEffect(() => {
    const change = () => {
      setTab(readTab());
      setReserve(false);
      setNote('');
      setSetup(false);
      setPartnerNotice('');
    };
    window.addEventListener('hashchange', change);
    return () => window.removeEventListener('hashchange', change);
  }, []);
  const [newPartner, setNewPartner] = useState('');
  const [editing, setEditing] = useState<string | null | undefined>(create ? null : undefined);
  const linked = () => location.hash.match(/^#(?:requests|vouchers|customers)\/([0-9a-f-]{36})$/i)?.[1] ?? '';
  const [related, setRelated] = useState<Row>();
  const [link, setLink] = useState(linked);
  useEffect(() => {
    function navigate() {
      setOpen('');
      setLink(linked());
      setRelated(undefined);
    }
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);
  useEffect(() => {
    if (!link) return;
    let active = true;
    api(`/admin/list/${page.toLowerCase()}?page=1&q=${link}`)
      .then((data) => {
        if (!active) return;
        const row = data.items.find((item: Row) => item.id === link);
        if (row) {
          setRelated(row);
          setOpen(link);
        } else setError('Record unavailable.');
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [link, page, api]);
  const [open, setOpen] = useState(''),
    [reason, setReason] = useState(''),
    [q, setQ] = useState(''),
    [status, setStatus] = useState(page === 'Requests' ? 'pending_review' : ''),
    [num, setNum] = useState(1);
  const [batch, setBatch] = useState(false);
  const pending = data.filter((row) => row.state === 'pending_review');
  const picked = pending.filter((row) => selected.includes(row.id));
  const [revision, setRevision] = useState(0);
  const [issued, setIssued] = useState<Issued>();
  const [copied, setCopied] = useState('');
  const [adding, setAdding] = useState(false);
  const [partnerId, setPartnerId] = useState(''),
    [from, setFrom] = useState(''),
    [to, setTo] = useState('');
  const [reserve, setReserve] = useState(false);
  const [count, setCount] = useState(0);
  function load() {
    setRevision((n) => n + 1);
  }
  useEffect(() => {
    let active = true;
    if (page === 'Requests') {
      setSelected([]);
      setBatch(false);
    }
    setLoading(true);
    const timer = setTimeout(
      () => {
        api(`/admin/list/${page.toLowerCase()}?${new URLSearchParams({ q, status, page: String(num) })}`)
          .then((result) => {
            if (active) {
              setData(result.items);
              setCount(result.total);
              setNum(result.current);
            }
          })
          .catch((e) => {
            if (active) setError(e.message);
          })
          .finally(() => {
            if (active) setLoading(false);
          });
      },
      q ? 180 : 0,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [page, api, q, status, num, revision]);
  useEffect(() => {
    if (page === 'Payouts' || page === 'Partners')
      api('/admin/payout-eligible')
        .then(setEligible)
        .catch((e) => setError(e.message));
  }, [page, api, revision]);
  function unlink() {
    if (link) {
      history.replaceState(null, '', `#${page.toLowerCase()}`);
      setLink('');
      setRelated(undefined);
    }
  }
  function toggle(id: string) {
    unlink();
    setReason('');
    setOpen(id);
    setError('');
    setNote('');
  }
  async function act(path: string, body: unknown) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await api(`/admin/${path}`, body);
      setBatch(false);
      setReason('');
      setSelected([]);
      setNote(result.message ?? 'Changes saved.');
      unlink();
      if (path === 'payouts' && page === 'Partners') {
        setReserve(false);
        setPartnerId('');
        setNote('Batch reserved. Open Payouts to approve it.');
      } else if (path === 'payouts') {
        setReserve(false);
        setOpen(result.id);
        setNum(1);
        setQ('');
        setStatus('');
      } else if (page !== 'Payouts') setOpen('');
      await load();
      changed();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const states: string[] =
    (
      {
        Vouchers: ['available', 'expired', 'revoked', 'redeemed'],
        Campaigns: ['draft', 'scheduled', 'active', 'paused', 'ended'],
        Requests: ['pending_review', 'issued', 'rejected'],
        Payouts: ['reserved', 'approved', 'paid', 'cancelled'],
        Receipts: ['submitted', 'approved', 'disputed', 'resubmission_required', 'rejected'],
      } as Record<string, string[]>
    )[page] ?? [];
  const profileId = page === 'Partners' && tab.length === 36 ? tab : '';
  const active = related?.id === open ? related : data.find((r) => r.id === open);
  const chosen = eligible.filter((r) => selected.includes(r.id));
  const total = (key: string) => (chosen.reduce((s, r) => s + Number(r[key]), 0) / 100).toFixed(2);
  const valid = !busy && reason.trim().length >= 3;
  const why = (
    <label>
      Decision reason
      <input
        value={reason}
        maxLength={255}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Explain this action"
      />
    </label>
  );
  function details(r: Row) {
    switch (page) {
      case 'Customers':
        return (
          <>
            <Facts
              items={[
                ['Upmind ID', r.upmind_customer_id || '—'],
                ['Joined', date(r.created_at)],
                ['Total discounts', money(r.discount ?? 0)],
              ]}
            />
            <CustomerHistory api={api} id={r.id} />
            <details>
              <summary>Edit customer name</summary>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void act(`customers/${r.id}/name`, {
                    name: new FormData(e.currentTarget).get('name'),
                    previous: r.name,
                    reason,
                  });
                }}
              >
                <label>
                  Display name
                  <input name="name" required maxLength={120} defaultValue={r.name} />
                </label>
                {why}
                <button disabled={!valid}>Save customer name</button>
              </form>
            </details>
            {superUser && (
              <RemoveCustomer
                key={r.id}
                email={r.email}
                busy={busy}
                available={Number(r.available)}
                remove={() =>
                  act(`users/${r.id}/remove`, { role: 'customer', previous: r.email, confirmed: true })
                }
              />
            )}
          </>
        );

      case 'Vouchers':
        return (
          <>
            <Facts
              items={[
                ['Campaign', r.campaign],
                ['Offer', r.offer],
                ['Issued', date(r.created_at, true)],
              ]}
            />
            <a href={`#customers/${r.user_id}`}>View customer</a> ·{' '}
            <a href={`#requests/${r.request_id}`}>View request</a>
            {r.redemption_id && (
              <>
                {' '}
                · <a href={`#redemptions/${r.redemption_id}`}>View redemption</a>
              </>
            )}
            {r.state === 'available' && (
              <>
                <h4>Send the existing voucher</h4>
                <p>
                  Email goes to the invoice address. SMS uses a verified phone or an eligible invoice phone.
                  Live delivery may incur charges.
                </p>
                {['email', 'sms'].map((channel) => (
                  <button
                    key={channel}
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(`Send the existing voucher by ${channel.toUpperCase()}?`))
                        void act(`vouchers/${r.id}/resend`, {
                          channel,
                          reason: `Dashboard resend by ${channel}`,
                          requestId: crypto.randomUUID(),
                        });
                    }}
                  >
                    Resend {channel === 'sms' ? 'SMS' : 'email'}
                  </button>
                ))}
                <h4>Disable voucher</h4>
                <p>Both actions permanently disable this voucher.</p>
                {['expire', 'revoke'].map((action) => (
                  <button
                    className="quiet"
                    key={action}
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(`${clean(action)} voucher ${r.code}? This permanently disables it.`))
                        void act(`vouchers/${r.id}/action`, {
                          action,
                          reason: `Dashboard action: ${action}`,
                        });
                    }}
                  >
                    {clean(action)} voucher
                  </button>
                ))}
              </>
            )}
          </>
        );
      case 'Campaigns':
        return (
          <>
            <p>
              {date(r.starts_at)} – {date(r.ends_at)}
            </p>
            <button
              onClick={() => {
                setOpen('');
                setEditing(r.id);
                window.scrollTo(0, 0);
              }}
            >
              Edit campaign
            </button>
            {['active', 'paused', 'ended']
              .filter((s) => s !== r.state)
              .map((s) => (
                <button
                  className="quiet"
                  key={s}
                  disabled={busy}
                  onClick={() => act(`campaigns/${r.id}/state`, { state: s })}
                >
                  {s === 'active' ? 'Activate' : s === 'paused' ? 'Pause' : 'End campaign'}
                </button>
              ))}
          </>
        );
      case 'Requests':
        return (
          <div className="requestDetails">
            <div className="requestHeading">
              <strong>{r.invoice_number}</strong>
              <Status value={r.state} />
            </div>
            <Facts
              items={[
                ['Customer name', r.customer_name || '—'],
                ['Email', r.email_key],
                ['Phone number', r.phone_unverified || '—'],
                ['Upmind ID', r.upmind_customer_id || '—'],
                ['Requested date', date(r.created_at, true)],
                ['Source', /^(SPECIAL|CUSTOM|TEST):/.test(r.invoice_number) ? 'Manual' : 'Upmind'],
              ]}
            />
            {r.voucher_id && (
              <p>
                Voucher <a href={`#vouchers/${r.voucher_id}`}>{r.voucher_code}</a>
              </p>
            )}
            {r.state === 'pending_review' && (
              <div className="requestActions">
                <button
                  className="quiet"
                  disabled={busy}
                  onClick={() => act(`requests/${r.id}/decision`, { decision: 'reject' })}
                >
                  Reject
                </button>
                <button
                  disabled={busy}
                  onClick={() => act(`requests/${r.id}/decision`, { decision: 'approve' })}
                >
                  Approve
                </button>
              </div>
            )}
          </div>
        );
      case 'Receipts':
        return (
          <>
            <p>
              {r.reference} · {date(r.created_at, true)} · Voucher {money(r.face_bdt * 100)} · Customer paid{' '}
              {money(r.customer_paid_bdt * 100)}
            </p>
            <a target="_blank" rel="noreferrer" href={`/api/admin/receipts/${r.id}/image`}>
              View private receipt
            </a>
            {r.status === 'submitted' ? (
              <>
                {why}
                {['approved', 'disputed', 'resubmission_required', 'rejected'].map((status) => (
                  <button
                    className={status === 'disputed' ? 'quiet' : ''}
                    key={status}
                    disabled={!valid}
                    onClick={() => act(`receipts/${r.id}/review`, { status, reason })}
                  >
                    {status === 'approved'
                      ? 'Approve receipt'
                      : status === 'disputed'
                        ? 'Dispute receipt'
                        : status === 'rejected'
                          ? 'Reject receipt'
                          : 'Request resubmission'}
                  </button>
                ))}
              </>
            ) : (
              <p>{r.review_reason}</p>
            )}
          </>
        );
      case 'Payouts':
        return (
          <>
            <p>
              Batch {r.id} · {r.allocated_rows} allocated
            </p>
            {r.state === 'paid' && (
              <p>
                {r.method} · {r.external_reference} · {r.transfer_date || date(r.paid_at)}{' '}
                {r.transfer_date && (
                  <a target="_blank" rel="noreferrer" href={`/api/admin/payouts/${r.id}/proof`}>
                    View private transfer proof
                  </a>
                )}
              </p>
            )}
            {['reserved', 'approved'].includes(r.state) && (
              <>
                {why}
                {r.state === 'reserved' && (
                  <button
                    disabled={!valid}
                    onClick={() => act(`payouts/${r.id}/action`, { action: 'approve', reason })}
                  >
                    Approve batch
                  </button>
                )}
                <button
                  className="quiet"
                  disabled={!valid}
                  onClick={() => act(`payouts/${r.id}/action`, { action: 'cancel', reason })}
                >
                  Cancel reservation
                </button>
                {r.state === 'approved' && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const fields = new FormData(e.currentTarget);
                      fields.set('reason', reason);
                      void act(`payouts/${r.id}/payment`, fields);
                    }}
                  >
                    <div className="coordinateFields">
                      <label>
                        Test transfer method
                        <input required name="method" maxLength={120} />
                      </label>
                      <label>
                        Test transfer reference
                        <input required name="reference" maxLength={255} />
                      </label>
                    </div>
                    <label>
                      Transfer date (Bangladesh)
                      <input type="date" name="transferDate" required />
                    </label>
                    <PhotoPicker label="Private transfer proof" name="proof" />
                    <label className="check">
                      <input type="checkbox" name="confirmed" value="yes" required />I checked the Test
                      transfer against this batch total.
                    </label>
                    <button disabled={!valid}>Record simulated payment</button>
                  </form>
                )}
              </>
            )}
          </>
        );
      case 'Audit':
        return (
          <>
            {r.actor_id && <Facts items={[['Account ID', r.actor_id]]} />}
            <p>Record · {r.entity_id}</p>
            {Object.entries(r.detail ?? {})
              .filter(([key]) => key !== 'actorRole')
              .map(([key, v]) => (
                <p key={key}>
                  <strong>{clean(key)} </strong>
                  {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                </p>
              ))}
          </>
        );
      default:
        return (
          <p>
            {page === 'Partners' ? 'Partner' : 'Customer'} ID · {r.id}
          </p>
        );
    }
  }
  if (page === 'Campaigns' && editing !== undefined)
    return (
      <div className="panel padded">
        <button className="quiet" onClick={() => setEditing(undefined)}>
          <ArrowLeft />
          Back to campaigns
        </button>
        <CampaignEditor
          api={api}
          campaignId={editing}
          onSaved={(id) => {
            setEditing(id);
            void load();
            changed();
          }}
        />
      </div>
    );
  return (
    <>
      {page === 'Partners' && (
        <>
          <nav className="partnerTabs" aria-label="Partner administration">
            {[
              ['Directory', '#partners'],
              ['Branches', '#partners/branches'],
              ['Team access', '#partners/team'],
            ].map(([label, href]) => (
              <a
                key={href}
                href={href}
                aria-current={(profileId ? 'Directory' : tab) === label ? 'page' : undefined}
              >
                {label}
              </a>
            ))}
          </nav>
          {partnerNotice && <p role="status">{partnerNotice}</p>}
          {setup && (
            <PartnerSetup
              api={api}
              branch={tab === 'Branches'}
              defaultPartner={newPartner}
              close={() => setSetup(false)}
              onCreated={(message, id) => {
                if (id) setNewPartner(id);
                setSetup(false);
                setPartnerNotice(message);
                load();
                changed();
              }}
            />
          )}
        </>
      )}
      {tab === 'Branches' && page === 'Partners' ? (
        <PartnerBranches api={api} revision={revision} add={() => setSetup(true)} />
      ) : tab === 'Team access' && page === 'Partners' ? (
        <div className="panel padded">
          <PartnerInvitations api={api} />
        </div>
      ) : (
        <>
          {page === 'Vouchers' && issued && (
            <Modal title="Voucher issued" close={() => setIssued(undefined)}>
              <div className="summary wrap">
                <p>Voucher code</p>
                <strong style={{ fontSize: '1.75rem', letterSpacing: 2, userSelect: 'all' }}>
                  {issued.code}
                </strong>
                <button
                  type="button"
                  className="quiet"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(issued.code);
                      setCopied('Code copied.');
                    } catch {
                      setCopied('Select the code above to copy it manually.');
                    }
                  }}
                >
                  Copy code
                </button>
                <span role="status">{copied}</span>
              </div>
              <Facts
                items={[
                  ['Invoice', issued.invoice],
                  ['Expires', date(issued.expires, true)],
                  ['Email', `${issued.email} · ${issued.emailDelivery}`],
                  ['SMS', `${issued.phone} · ${issued.delivery}`],
                ]}
              />
              <p>Check Deliveries for the latest status of each message.</p>
              <button onClick={() => setIssued(undefined)}>Done</button>
            </Modal>
          )}
          {page === 'Vouchers' && adding && (
            <IssueVoucher
              api={api}
              close={() => setAdding(false)}
              issued={(result) => {
                setAdding(false);
                setCopied('');
                setIssued(result);
                setQ('');
                setNum(1);
                setStatus('');
                load();
                changed();
              }}
            />
          )}
          {reserve && (
            <Modal title="New payout" close={() => setReserve(false)} busy={busy}>
              {error && (
                <p role="alert" className="error">
                  {error}
                </p>
              )}
              <h2>Approved, unpaid redemptions</h2>
              <p>Select up to 200 visits for one partner. Test reservations send no funds.</p>
              <div className="coordinateFields">
                <label>
                  From date
                  <input
                    type="date"
                    value={from}
                    max={to}
                    onChange={(e) => {
                      setFrom(e.target.value);
                      setSelected([]);
                    }}
                  />
                </label>
                <label>
                  Through date
                  <input
                    type="date"
                    value={to}
                    min={from}
                    onChange={(e) => {
                      setTo(e.target.value);
                      setSelected([]);
                    }}
                  />
                </label>
              </div>
              <div className="eligible">
                {eligible
                  .filter(
                    (r) =>
                      (!partnerId || partnerId === r.partner_id) &&
                      (!from || r.visit_date >= from) &&
                      (!to || r.visit_date <= to),
                  )
                  .map((r) => (
                    <label className="check" key={r.id}>
                      <input
                        type="checkbox"
                        disabled={busy || (chosen.length > 0 && chosen[0].partner_id !== r.partner_id)}
                        checked={selected.includes(r.id)}
                        onChange={(e) =>
                          setSelected(
                            e.target.checked ? [...selected, r.id] : selected.filter((id) => id !== r.id),
                          )
                        }
                      />
                      <span className="wrap">
                        {r.partner} · {r.visit_date} · {r.reference} · {money(r.payable_poisha)}
                      </span>
                    </label>
                  ))}
              </div>
              <p role="status">
                {chosen.length} selected · Bills BDT {total('bill_poisha')} · Customer paid BDT{' '}
                {total('due_poisha')} · Partner payable BDT {total('payable_poisha')}
              </p>
              <button
                disabled={busy || !chosen.length || chosen.length > 200}
                onClick={() => act('payouts', { partnerId: chosen[0].partner_id, redemptionIds: selected })}
              >
                Reserve selected rows
              </button>
            </Modal>
          )}
          {!active && note && (
            <p className="successNote" role="status">
              {note}
            </p>
          )}
          {!active && !batch && !reserve && !adding && error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          {profileId ? (
            <PartnerProfile
              key={profileId}
              id={profileId}
              api={api}
              payout={() => {
                setPartnerId(profileId);
                setSelected([]);
                setReserve(true);
              }}
              changed={() => {
                load();
                changed();
              }}
              removed={() => {
                location.hash = 'partners';
                load();
                changed();
              }}
            />
          ) : (
            <div className="panel">
              <div className="tableTools">
                <div className="search">
                  <Search />
                  <input
                    aria-label={`Search ${page.toLowerCase()}`}
                    placeholder={`Search ${page.toLowerCase()}…`}
                    type="search"
                    maxLength={150}
                    value={q}
                    onChange={(e) => {
                      setQ(e.target.value);
                      setNum(1);
                      toggle('');
                    }}
                  />
                </div>
                {states.length > 0 && (
                  <select
                    aria-label="Filter by status"
                    value={status}
                    onChange={(e) => {
                      setStatus(e.target.value);
                      setNum(1);
                      toggle('');
                    }}
                  >
                    <option value="">All statuses</option>
                    {states.map((s) => (
                      <option key={s} value={s}>
                        {clean(s)}
                      </option>
                    ))}
                  </select>
                )}
                {page === 'Vouchers' && (
                  <button
                    onClick={() => {
                      toggle('');
                      setAdding(true);
                    }}
                  >
                    <Plus />
                    Issue voucher
                  </button>
                )}
                {page === 'Payouts' && (
                  <button
                    onClick={() => {
                      toggle('');
                      setReserve(true);
                    }}
                  >
                    <Plus />
                    New payout
                  </button>
                )}
                {page === 'Partners' && (
                  <button onClick={() => setSetup(true)}>
                    <Plus />
                    Add partner
                  </button>
                )}
                {page === 'Campaigns' && (
                  <button onClick={() => setEditing(null)}>
                    <Plus />
                    Create campaign
                  </button>
                )}
              </div>
              {page === 'Requests' && !loading && pending.length > 0 && (
                <div className="tableTools reviewTools">
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={picked.length === pending.length}
                      onChange={(e) => setSelected(e.target.checked ? pending.map((r) => r.id) : [])}
                    />
                    Select pending on this page ({pending.length})
                  </label>
                  <button
                    className="quiet"
                    disabled={busy}
                    onClick={() => {
                      load();
                      changed();
                    }}
                  >
                    Refresh
                  </button>
                  <button
                    disabled={busy || !picked.length}
                    onClick={() => {
                      toggle('');
                      setBatch(true);
                    }}
                  >
                    Approve selected ({picked.length})
                  </button>
                </div>
              )}
              {batch && (
                <Modal title="Review selected requests" busy={busy} close={() => setBatch(false)}>
                  <div className="reviewList">
                    {picked.map((r) => (
                      <div key={r.id}>
                        <strong>
                          {r.invoice_number} · {r.customer_name || '—'}
                        </strong>
                        <span>{r.email_key}</span>
                      </div>
                    ))}
                  </div>
                  {error && (
                    <p className="error" role="alert">
                      {error}
                    </p>
                  )}
                  <button
                    disabled={busy || !picked.length}
                    onClick={() => act('requests/approve', { ids: picked.map((r) => r.id), confirmed: true })}
                  >
                    Confirm approval ({picked.length})
                  </button>
                </Modal>
              )}
              <AdminTable
                title={page}
                rows={loading ? [] : data}
                columns={columns[page].map((label) => ({
                  label,
                  right: [
                    'Bill',
                    'Discount',
                    'Allocated',
                    'Value',
                    'Issued',
                    'Redeemed',
                    'Available',
                    'Branches',
                    'Active branches',
                  ].includes(label),
                }))}
                loading={loading}
                cells={(r) => {
                  const values = cells(page, r);
                  if (page === 'Requests' && r.state === 'pending_review')
                    values[0] = (
                      <div className="reviewInvoice">
                        <label className="check" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={`Select invoice ${r.invoice_number}`}
                            checked={selected.includes(r.id)}
                            onChange={(e) =>
                              setSelected(
                                e.target.checked ? [...selected, r.id] : selected.filter((id) => id !== r.id),
                              )
                            }
                          />
                        </label>
                        <span>{values[0]}</span>
                      </div>
                    );
                  return values;
                }}
                action={page === 'Partners' ? 'Open partner' : 'View details'}
                select={(r) => {
                  if (page === 'Partners') location.hash = `partners/${r.id}`;
                  else toggle(r.id);
                }}
              />
              <Pager page={num} size={10} total={count} onPage={setNum} />
              {active && (
                <Modal
                  title={`${({ Vouchers: 'Voucher', Campaigns: 'Campaign', Requests: 'Request', Customers: 'Customer', Partners: 'Partner', Receipts: 'Receipt', Payouts: 'Payout', Audit: 'Audit event' } as Record<string, string>)[page]} details`}
                  close={() => toggle('')}
                  busy={busy}
                >
                  {note && (
                    <p className="successNote" role="status">
                      {note}
                    </p>
                  )}
                  {error && (
                    <p className="error" role="alert">
                      {error}
                    </p>
                  )}
                  {page === 'Requests' ? (
                    details(active)
                  ) : (
                    <>
                      <Facts items={cells(page, active).map((v, i) => [columns[page][i], v])} />
                      <div className="detailActions">{details(active)}</div>
                    </>
                  )}
                </Modal>
              )}
            </div>
          )}
        </>
      )}
    </>
  );
}

function RemoveCustomer({
  email,
  available,
  busy,
  remove,
}: {
  email: string;
  available: number;
  busy: boolean;
  remove: () => Promise<void>;
}) {
  const [confirm, setConfirm] = useState(false);
  return (
    <div className="removeCustomer">
      {!confirm ? (
        <button className="quiet" disabled={busy} onClick={() => setConfirm(true)}>
          Remove customer
        </button>
      ) : (
        <>
          <strong>Remove {email}?</strong>
          {available > 0 ? (
            <p>This customer has active vouchers. Resolve them in Vouchers before removing the account.</p>
          ) : (
            <p>
              Removal ends all sessions and frees the email for reuse. Voucher, redemption and audit history
              stays on the original account. You cannot undo this here.
            </p>
          )}
          <div className="memberActions">
            {available === 0 && (
              <button disabled={busy} onClick={() => void remove()}>
                Confirm removal
              </button>
            )}
            <button className="quiet" disabled={busy} onClick={() => setConfirm(false)}>
              Cancel
            </button>
          </div>
        </>
      )}
    </div>
  );
}
