import { useEffect, useState } from 'react';

import { RefreshCw, Store, ReceiptText, Clock3 } from 'lucide-react';
type Request = {
  id: string;
  pos_code: string;
  customer_name: string;
  customer_phone: string | null;
  phone_verified: number;
  bill_poisha: number;
  discount: number;
  expires_at: string;
};
type Branch = { id: string; name: string; partner_name: string; items: Request[] };
import type { Api } from './AdminShared';
const amount = (poisha: number) =>
  new Intl.NumberFormat('en-BD', { style: 'currency', currency: 'BDT' }).format(poisha / 100);

export function PartnerQueue({
  api,
  onApproved,
}: {
  api: Api;
  onApproved: (result: import('./AdminShared').RedemptionResult) => void;
}) {
  const [branches, setBranches] = useState<Branch[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState('');
  const [review, setReview] = useState<{ id: string; key: string } | null>(null),
    [busy, setBusy] = useState(false),
    [revision, reload] = useState(0);
  const [filter, setFilter] = useState('');
  const [updated, setUpdated] = useState<Date>();
  const [approvalError, setApprovalError] = useState('');
  useEffect(() => {
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const result = await api('/partner/pending');
        if (active) {
          setBranches(result);
          setUpdated(new Date());
          setFilter((id) => (result.some((b: Branch) => b.id === id) ? id : ''));
          setError('');
        }
      } catch (e) {
        if (active) {
          setError((e as Error).message);
          setBranches([]);
        }
      } finally {
        if (active) {
          setLoading(false);
          timer = setTimeout(load, 5000);
        }
      }
    }
    void load();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [api, revision]);
  async function approve() {
    if (!review || busy) return;
    setBusy(true);
    setApprovalError('');
    try {
      const result = await api(`/intents/${review.id}/confirm`, { idempotencyKey: review.key });
      onApproved(result);
    } catch (e) {
      setApprovalError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const shown = branches.filter((b) => !filter || b.id === filter);
  const pending = shown.filter((b) => b.items.length > 0);
  const count = pending.reduce((total, b) => total + b.items.length, 0);
  const time = (value: Date) =>
    value.toLocaleTimeString('en-GB', {
      timeZone: 'Asia/Dhaka',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  return (
    <section id="pending-requests" className="partnerQueue">
      <div className="queueToolbar">
        <div>
          <h1>Pending redemptions</h1>
          {updated && !error && <small>Updated at {time(updated)} Dhaka time</small>}
        </div>
        <button
          className="quiet"
          disabled={loading}
          onClick={() => {
            setLoading(true);
            reload((n) => n + 1);
          }}
        >
          <RefreshCw aria-hidden="true" size={15} /> Refresh
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {approvalError && (
        <p className="error" role="alert">
          {approvalError}
        </p>
      )}
      {!error && (
        <div className="queueSheet">
          <div className="branchFilter">
            <Store size={18} aria-hidden="true" />
            {branches.length > 1 ? (
              <select
                aria-label="Filter by branch"
                value={filter}
                disabled={busy}
                onChange={(e) => {
                  setFilter(e.target.value);
                  setReview(null);
                  setApprovalError('');
                }}
              >
                <option value="">All branches ({branches.length})</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.partner_name} · {b.name} ({b.items.length})
                  </option>
                ))}
              </select>
            ) : (
              <strong>
                {branches.length ? `${branches[0].partner_name} · ${branches[0].name}` : 'Branches'}
              </strong>
            )}
            <span>{count} waiting</span>
          </div>
          {loading && !updated ? (
            <p role="status">Loading requests…</p>
          ) : (
            !count && (
              <div className="emptyQueue">
                <ReceiptText aria-hidden="true" size={36} strokeWidth={1.4} />
                <h2>{branches.length ? 'No requests waiting' : 'No active branches'}</h2>
                <p>
                  {branches.length
                    ? 'New requests appear here automatically.'
                    : 'Ask your administrator to assign an active branch.'}
                </p>
              </div>
            )
          )}
          {pending.map((b) => (
            <div key={b.id} className="queueGroup">
              {shown.length > 1 && (
                <h2>
                  {b.partner_name} · {b.name}
                </h2>
              )}
              {b.items.map((item) => (
                <article className="queueItem" key={item.id}>
                  <div className="queueIdentity">
                    <strong className="posCode">{item.pos_code}</strong>
                    <small>
                      <Clock3 aria-hidden="true" size={13} /> Expires {time(new Date(item.expires_at))}
                    </small>
                  </div>
                  <div className="queueCustomer">
                    <strong>{item.customer_name}</strong>
                    <small>
                      {item.customer_phone || 'No phone on file'}{' '}
                      {item.customer_phone && (item.phone_verified ? '· verified' : '· unverified')}
                    </small>
                  </div>
                  <dl className="queueFigures">
                    {[
                      ['Bill', item.bill_poisha],
                      ['Discount', item.discount],
                      ['Customer pays', item.bill_poisha - item.discount],
                    ].map(([label, value]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{amount(Number(value))}</dd>
                      </div>
                    ))}
                  </dl>
                  {review?.id === item.id ? (
                    <div className="approveRequest">
                      <p>
                        Match <strong>{item.pos_code}</strong> on the customer’s screen, then add it to the
                        POS receipt.
                      </p>
                      <button
                        className="quiet"
                        disabled={busy}
                        onClick={() => {
                          setReview(null);
                          setApprovalError('');
                        }}
                      >
                        Cancel
                      </button>
                      <button disabled={busy} onClick={approve}>
                        Approve {amount(item.discount)}
                      </button>
                    </div>
                  ) : (
                    <button
                      disabled={busy}
                      onClick={() => {
                        setApprovalError('');
                        setReview({ id: item.id, key: crypto.randomUUID() });
                      }}
                    >
                      Review request
                    </button>
                  )}
                </article>
              ))}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
