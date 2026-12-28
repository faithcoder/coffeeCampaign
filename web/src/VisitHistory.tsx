import { useEffect, useState } from 'react';
import type { Api } from './AdminShared';
const blank = {
  partner: '',
  branch: '',
  campaign: '',
  minBill: '',
  maxBill: '',
  search: '',
  from: '',
  to: '',
  billBand: 'all',
  receipt: 'all',
  payout: 'all',
};
export function VisitHistory({
  api,
  onOpen,
  role,
}: {
  api: Api;
  role: string;
  onOpen?: (record: import('./Redemptions').Visit) => void;
}) {
  const [form, setForm] = useState(blank),
    [query, setQuery] = useState(''),
    [page, setPage] = useState(1),
    [data, setData] = useState<{
      items: import('./Redemptions').Visit[];
      totals?: Record<string, number>;
      total: number;
      pageSize: number;
    }>({ items: [], total: 0, pageSize: 20 }),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(false);

  const statement = role === 'partner',
    t = data.totals;
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    api(`/history?${query}&page=${page}`)
      .then((result) => {
        if (alive) setData(result);
      })
      .catch((e) => {
        if (alive) {
          setError(e.message);
          setData({ items: [], total: 0, pageSize: 20 });
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [query, page, api]);
  const money = (value: unknown) =>
    new Intl.NumberFormat('en-BD', { style: 'currency', currency: 'BDT' }).format(Number(value) / 100);
  if (role === 'customer')
    return (
      <section className="customerHistory">
        <h2>Redeemed vouchers</h2>
        {error ? (
          <p role="alert">{error}</p>
        ) : loading ? (
          <p role="status">Loading redemptions…</p>
        ) : data.items.length ? (
          <ul>
            {data.items.map((r) => (
              <li key={r.id}>
                <button
                  className="visitRow"
                  onClick={() => onOpen?.(r)}
                  aria-label={`View redemption ${r.pos_code}`}
                >
                  <code>{r.pos_code}</code>
                  <strong>{r.partner_name}</strong>
                  <span>{r.outlet_name}</span>
                  <time>
                    {new Date(r.created_at).toLocaleDateString('en-GB', {
                      timeZone: 'Asia/Dhaka',
                      dateStyle: 'medium',
                    })}
                  </time>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p>Your redeemed vouchers will appear here.</p>
        )}
        {data.total > data.pageSize && (
          <div>
            <button disabled={page === 1} onClick={() => setPage(page - 1)}>
              Previous
            </button>
            <button disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>
              Next
            </button>
          </div>
        )}
      </section>
    );
  return (
    <section id="partner-statement" className="visitLog">
      <h2>{role === 'partner' ? 'Partner statement' : 'Visit history'}</h2>
      <details>
        <summary>Filter history</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const params = new URLSearchParams();
            for (const [key, value] of Object.entries(form)) if (value) params.set(key, value);
            setQuery(params.toString());
            setPage(1);
          }}
        >
          <label>
            Search invoice, reference or branch
            <input value={form.search} onChange={(e) => setForm({ ...form, search: e.target.value })} />
          </label>
          <label>
            Partner name
            <input value={form.partner} onChange={(e) => setForm({ ...form, partner: e.target.value })} />
          </label>
          <label>
            Branch name contains
            <input value={form.branch} onChange={(e) => setForm({ ...form, branch: e.target.value })} />
          </label>
          <label>
            Campaign name contains
            <input value={form.campaign} onChange={(e) => setForm({ ...form, campaign: e.target.value })} />
          </label>
          <div className="coordinateFields">
            <label>
              Minimum bill (BDT)
              <input
                inputMode="decimal"
                value={form.minBill}
                onChange={(e) => setForm({ ...form, minBill: e.target.value })}
              />
            </label>
            <label>
              Maximum bill (BDT)
              <input
                inputMode="decimal"
                value={form.maxBill}
                onChange={(e) => setForm({ ...form, maxBill: e.target.value })}
              />
            </label>
          </div>
          <div className="coordinateFields">
            <label>
              From date (Bangladesh)
              <input
                type="date"
                value={form.from}
                onChange={(e) => setForm({ ...form, from: e.target.value })}
              />
            </label>
            <label>
              Through date (Bangladesh)
              <input type="date" value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} />
            </label>
          </div>
          <label>
            Bill amount
            <select value={form.billBand} onChange={(e) => setForm({ ...form, billBand: e.target.value })}>
              <option value="all">All bills</option>
              <option value="below500">Below ৳500</option>
              <option value="equal500">Exactly ৳500</option>
              <option value="above500">Above ৳500</option>
            </select>
          </label>
          <label>
            Receipt status
            <select value={form.receipt} onChange={(e) => setForm({ ...form, receipt: e.target.value })}>
              {[
                'all',
                'missing',
                'submitted',
                'approved',
                'disputed',
                'rejected',
                'resubmission_required',
              ].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <label>
            Payout status
            <select value={form.payout} onChange={(e) => setForm({ ...form, payout: e.target.value })}>
              {['all', 'unallocated', 'reserved', 'approved', 'paid'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <button disabled={loading}>Apply history filters</button>
          <button
            className="quiet"
            type="button"
            onClick={() => {
              setForm(blank);
              setQuery('');
              setPage(1);
            }}
          >
            Clear filters
          </button>
        </form>
      </details>
      <a className="downloadLink" href={`/api/history/export?${query}`}>
        Export filtered CSV
      </a>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {loading ? (
        <p role="status">Loading history…</p>
      ) : (
        <>
          <p>
            {data.total} matching visit{data.total === 1 ? '' : 's'}.
          </p>
          {!!data.total && t && (
            <div className="summary">
              <h3>All matching visits</h3>
              <dl>
                {Object.entries({
                  face: 'Voucher face value',
                  bill: 'Bills',
                  discount: 'Discount',
                  forfeited: 'Forfeited',
                  due: 'Customer paid',
                  ...(statement
                    ? {
                        payable: 'Original payable',
                        held: 'Held for receipts',
                        paid: 'Paid to partner',
                        adjustment: 'Adjustments',
                      }
                    : {}),
                }).map(([key, label]) => (
                  <div key={key} style={{ display: 'contents' }}>
                    <dt>{label}</dt>
                    <dd>{money(t[key])}</dd>
                  </div>
                ))}
              </dl>
              {statement && (
                <p>
                  Outstanding including holds{' '}
                  <strong>{money(Number(t.payable) + Number(t.adjustment) - Number(t.paid))}</strong>
                </p>
              )}
            </div>
          )}
          {data.items.map((r) => (
            <article className="history wrap" key={r.id}>
              <strong>
                {r.partner_name} · {r.outlet_name}
              </strong>
              <p>
                {new Date(r.created_at).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' })} (Bangladesh)
                <br />
                Invoice {r.invoice_number}
              </p>
              <p>
                Bill {money(r.bill_poisha)} · Discount {money(r.discount_poisha)} · Customer paid{' '}
                {money(r.due_poisha)} · Forfeited {money(r.forfeited_poisha)}
              </p>
              <p>
                Receipt: {r.receipt_status} · Payout: {r.payout_status}
              </p>
              <p>{r.campaign_name}</p>
              {statement && (
                <p>
                  Payable {money(r.payable_poisha)} · Paid {money(r.paid_poisha)} · Adjustments{' '}
                  {money(r.adjustment_poisha)}
                  {r.transfer_date && ` · Transferred ${r.transfer_date}`}
                </p>
              )}
              <p>
                POS voucher <strong>{r.pos_code}</strong>
              </p>
              <code className="wrap">{r.reference}</code>
              {onOpen && (
                <button className="quiet" onClick={() => onOpen(r)}>
                  View details / upload receipt
                </button>
              )}
            </article>
          ))}
          {!data.items.length && <p>No visits match these filters.</p>}
          <div className="pagination">
            <button disabled={page === 1} onClick={() => setPage((p) => p - 1)}>
              Previous visits
            </button>
            <span>
              Page {page} of {Math.max(1, Math.ceil(data.total / data.pageSize))}
            </span>
            <button disabled={page * data.pageSize >= data.total} onClick={() => setPage((p) => p + 1)}>
              Next visits
            </button>
          </div>
        </>
      )}
    </section>
  );
}
