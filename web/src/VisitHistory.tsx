import { useEffect, useState } from 'react';
import { Modal, Facts } from './AdminTable';
import { ReceiptPanel } from './ReceiptPanel';
import type { Visit } from './Redemptions';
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
  csrf,
  api,
  onOpen,
  role,
}: {
  csrf: string;
  api: Api;
  role: string;
  onOpen?: (record: Visit) => void;
}) {
  const [form, setForm] = useState(blank),
    [query, setQuery] = useState(''),
    [page, setPage] = useState(1),
    [data, setData] = useState<{
      items: Visit[];
      totals?: Record<string, number>;
      total: number;
      pageSize: number;
    }>({ items: [], total: 0, pageSize: 20 }),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(false);

  const t = data.totals;
  const [selected, select] = useState<Visit>();
  const [uploading, setUploading] = useState(false);
  const [revision, reload] = useState(0);
  const [filters, setFilters] = useState(false);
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
  }, [query, page, api, revision]);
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
      <div className="statementHeading">
        <h2>Partner statement</h2>
        <a className="downloadLink" href={`/api/history/export?${query}`}>
          Export filtered CSV
        </a>
      </div>
      <details open={filters} onToggle={(e) => setFilters(e.currentTarget.open)}>
        <summary>Filter history</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const params = new URLSearchParams();
            for (const [key, value] of Object.entries(form)) if (value) params.set(key, value);
            setFilters(false);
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
            <>
              <dl className="statementTotals">
                <div>
                  <dt>Payable</dt>
                  <dd>{money(t.payable)}</dd>
                </div>
                <div>
                  <dt>Held for receipts</dt>
                  <dd>{money(t.held)}</dd>
                </div>
                <div>
                  <dt>Paid</dt>
                  <dd>{money(t.paid)}</dd>
                </div>
                <div>
                  <dt>Outstanding incl. holds</dt>
                  <dd>{money(Number(t.payable) + Number(t.adjustment) - Number(t.paid))}</dd>
                </div>
              </dl>
              <details className="statementBreakdown">
                <summary>Full totals</summary>
                <Facts
                  items={Object.entries({
                    face: 'Voucher face value',
                    bill: 'Bills',
                    discount: 'Discount',
                    forfeited: 'Forfeited',
                    due: 'Customer paid',
                    adjustment: 'Adjustments',
                  }).map(([key, label]) => [label, money(t[key])])}
                />
              </details>
            </>
          )}
          {data.items.length ? (
            <table className="statementTable" aria-label="Partner redemptions">
              <thead>
                <tr>
                  <th>Voucher / Date</th>
                  <th className="wideCell">Branch</th>
                  <th className="wideCell amount">Bill</th>
                  <th className="amount">Payable</th>
                  <th className="wideCell">Receipt</th>
                  <th className="wideCell">Payout</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((r) => (
                  <tr key={r.id} onClick={() => select(r)}>
                    <td>
                      <strong>{r.pos_code}</strong>
                      <small>
                        {new Date(r.created_at).toLocaleDateString('en-GB', {
                          timeZone: 'Asia/Dhaka',
                          dateStyle: 'medium',
                        })}
                      </small>
                      <small className="compactCell">{r.outlet_name}</small>
                    </td>
                    <td className="wideCell">
                      {r.outlet_name}
                      <small>{r.partner_name}</small>
                    </td>
                    <td className="wideCell amount">{money(r.bill_poisha)}</td>
                    <td className="amount">
                      {money(r.payable_poisha)}
                      <small className="compactCell">{r.payout_status}</small>
                    </td>
                    <td className="wideCell">
                      <span className="statementStatus" data-status={r.receipt_status}>
                        {r.receipt_status.replaceAll('_', ' ')}
                      </span>
                    </td>
                    <td className="wideCell">
                      <span className="statementStatus" data-status={r.payout_status}>
                        {r.payout_status}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="quiet"
                        aria-label={`View details for ${r.pos_code}`}
                        aria-haspopup="dialog"
                        onClick={(e) => {
                          e.stopPropagation();
                          select(r);
                        }}
                      >
                        View
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p>No visits match these filters.</p>
          )}
          {data.total > data.pageSize && (
            <div className="pagination">
              <button disabled={page === 1} onClick={() => setPage(page - 1)}>
                Previous visits
              </button>
              <span>
                Page {page} of {Math.ceil(data.total / data.pageSize)}
              </span>
              <button disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>
                Next visits
              </button>
            </div>
          )}
        </>
      )}
      {selected && (
        <Modal title="Statement details" busy={uploading} close={() => select(undefined)}>
          <strong className="statementCode">{selected.pos_code}</strong>
          <p>
            {selected.partner_name} · {selected.outlet_name}
          </p>
          <Facts
            items={[
              [
                'Date (Dhaka)',
                new Date(selected.created_at).toLocaleString('en-GB', {
                  timeZone: 'Asia/Dhaka',
                  dateStyle: 'medium',
                  timeStyle: 'short',
                }),
              ],
              ['Invoice', selected.invoice_number],
              ['Campaign', selected.campaign_name],
              ['Reference', selected.reference],
            ]}
          />
          <h3>Bill breakdown</h3>
          <Facts
            items={[
              ['Bill', money(selected.bill_poisha)],
              ['Voucher discount', money(selected.discount_poisha)],
              ['Customer paid', money(selected.due_poisha)],
              ['Unused value forfeited', money(selected.forfeited_poisha)],
            ]}
          />
          <h3>Settlement</h3>
          <Facts
            items={[
              ['Payable', money(selected.payable_poisha)],
              ['Adjustments', money(selected.adjustment_poisha)],
              ['Paid', money(selected.paid_poisha)],
              ['Payout status', selected.payout_status],
              ['Receipt status', selected.receipt_status.replaceAll('_', ' ')],
            ]}
          />
          {selected.transfer_date && <p>Transferred {selected.transfer_date}</p>}
          <ReceiptPanel
            id={selected.id}
            api={api}
            csrf={csrf}
            onBusy={setUploading}
            onSubmitted={() => {
              select({ ...selected, receipt_status: 'submitted' });
              reload((n) => n + 1);
            }}
          />
        </Modal>
      )}
    </section>
  );
}
