import { useEffect, useState } from 'react';
import { Modal, Facts } from './AdminTable';
import { ReceiptPanel } from './ReceiptPanel';
import type { Visit } from './Redemptions';
import type { Api } from './AdminShared';
const blank = { search: '', date: '', status: '' };
const statuses = {
  receipt: ['missing', 'submitted', 'approved', 'disputed', 'rejected', 'resubmission_required'],
  payout: ['unallocated', 'reserved', 'approved', 'paid'],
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
  useEffect(() => {
    const timer = setTimeout(() => {
      const params = new URLSearchParams();
      if (form.search.trim()) params.set('search', form.search.trim());
      if (form.date) {
        params.set('from', form.date);
        params.set('to', form.date);
      }
      if (form.status) {
        const [field, value] = form.status.split(':');
        params.set(field, value);
      }
      setQuery(params.toString());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [form]);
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
    new Intl.NumberFormat('en-BD', { style: 'currency', currency: 'BDT' }).format(Number(value ?? 0) / 100);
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
      {t && (
        <div className="statementSummary">
          <dl className="statementTotals">
            {Object.entries({
              'Outstanding incl. holds': Number(t.payable) + Number(t.adjustment) - Number(t.paid),
              Payable: t.payable,
              'Held for receipts': t.held,
              Paid: t.paid,
            }).map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{money(value)}</dd>
              </div>
            ))}
          </dl>
          <dl className="statementBreakdown">
            {Object.entries({
              bill: 'Bills',
              discount: 'Discount',
              due: 'Customer paid',
              face: 'Voucher value',
              forfeited: 'Forfeited',
              adjustment: 'Adjustments',
            }).map(([key, label]) => (
              <div key={key}>
                <dt>{label}</dt>
                <dd>{money(t[key])}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
      <div className="statementFilters">
        <label>
          Search statements
          <input
            type="search"
            maxLength={254}
            placeholder="Name, email, phone, voucher, invoice, branch…"
            value={form.search}
            onChange={(e) => setForm({ ...form, search: e.target.value })}
          />
        </label>
        <label>
          Date (Dhaka)
          <input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
        </label>
        <label>
          Status
          <select
            aria-label="Statement status"
            value={form.status}
            onChange={(e) => setForm({ ...form, status: e.target.value })}
          >
            <option value="">All statuses</option>
            {Object.entries(statuses).map(([field, values]) => (
              <optgroup key={field} label={field === 'receipt' ? 'Receipt' : 'Payout'}>
                {values.map((v) => (
                  <option value={`${field}:${v}`} key={v}>
                    {field === 'receipt' ? 'Receipt' : 'Payout'} · {v.replaceAll('_', ' ')}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
      </div>
      <div className="statementCount" aria-live="polite">
        <span>
          {loading ? 'Updating…' : error ? '' : `${data.total} matching visit${data.total === 1 ? '' : 's'}.`}
        </span>
        {(form.search || form.date || form.status) && (
          <button type="button" onClick={() => setForm(blank)}>
            Clear filters
          </button>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!error && (!loading || data.items.length > 0) && (
        <>
          {data.items.length ? (
            <table className="statementTable" aria-label="Partner redemptions">
              <thead>
                <tr>
                  <th>Voucher / Date</th>
                  <th>Customer name</th>
                  <th>Email</th>
                  <th>Phone number</th>
                  <th>Branch</th>
                  <th className="amount">Bill</th>
                  <th className="amount">Payable</th>
                  <th>Receipt</th>
                  <th>Payout</th>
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
                    </td>
                    <td data-label="Customer">
                      <strong>{r.customer_name || '—'}</strong>
                    </td>
                    <td data-label="Email">{r.customer_email || '—'}</td>
                    <td data-label="Phone">{r.customer_phone || '—'}</td>
                    <td data-label="Branch">
                      {r.outlet_name}
                      <small>{r.partner_name}</small>
                    </td>
                    <td data-label="Bill" className="amount">
                      {money(r.bill_poisha)}
                    </td>
                    <td data-label="Payable" className="amount">
                      {money(r.payable_poisha)}
                    </td>
                    <td data-label="Receipt">
                      <span className="statementStatus" data-status={r.receipt_status}>
                        {r.receipt_status.replaceAll('_', ' ')}
                      </span>
                    </td>
                    <td data-label="Payout">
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
          <h3>Customer</h3>
          <Facts
            items={[
              ['Name', selected.customer_name],
              ['Email', selected.customer_email],
              ['Invoice phone', selected.customer_phone || '—'],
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
