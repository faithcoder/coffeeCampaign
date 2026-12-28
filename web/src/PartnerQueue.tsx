import { useEffect, useState } from 'react';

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
  useEffect(() => {
    let active = true,
      timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const result = await api('/partner/pending');
        if (active) {
          setBranches(result);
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
    try {
      const result = await api(`/intents/${review.id}/confirm`, { idempotencyKey: review.key });
      onApproved(result);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section id="pending-requests" className="partnerQueue">
      <div className="queueHeading">
        <h2>Pending redemptions</h2>
        <button className="quiet" onClick={() => reload((n) => n + 1)}>
          Refresh
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {loading ? (
        <p>Loading branches…</p>
      ) : !error && !branches.length ? (
        <p>No active branches assigned.</p>
      ) : null}
      {branches.map((branch) => (
        <article key={branch.id} className="queueBranch">
          <div className="queueHeading">
            <div>
              <small>{branch.partner_name}</small>
              <h3>{branch.name}</h3>
            </div>
            <span>{branch.items.length} pending</span>
          </div>
          {branch.items.length === 0 ? (
            <p>No requests waiting.</p>
          ) : (
            branch.items.map((item) => (
              <div className="queueItem" key={item.id}>
                <div>
                  <small>POS voucher code</small>
                  <strong className="posCode">{item.pos_code}</strong>
                </div>
                <div>
                  <strong>{item.customer_name}</strong>
                  <p>
                    {item.customer_phone || 'No phone on file'}{' '}
                    {item.customer_phone &&
                      (item.phone_verified ? '· verified' : '· invoice phone (unverified)')}
                  </p>
                </div>
                <p>
                  Bill {amount(item.bill_poisha)} · Discount {amount(item.discount)} · Customer pays{' '}
                  {amount(item.bill_poisha - item.discount)}
                </p>
                <small>
                  Expires {new Date(item.expires_at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka' })}{' '}
                  · Dhaka
                </small>
                {review?.id === item.id ? (
                  <div>
                    <p>
                      Match the code on the customer’s screen. After approval, enter it on the POS receipt.
                    </p>
                    <button disabled={busy} onClick={approve}>
                      Approve {amount(item.discount)}
                    </button>
                    <button className="quiet" disabled={busy} onClick={() => setReview(null)}>
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button
                    disabled={busy}
                    onClick={() => setReview({ id: item.id, key: crypto.randomUUID() })}
                  >
                    Review request
                  </button>
                )}
              </div>
            ))
          )}
        </article>
      ))}
    </section>
  );
}
