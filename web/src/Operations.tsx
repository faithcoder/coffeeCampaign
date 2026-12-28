import { useEffect, useState } from 'react';
import { type Api, clean, date, money } from './AdminShared';
import { AdminTable, Facts, Modal } from './AdminTable';

type IntegrationStatus = {
  apiVersion: number;
  configured: boolean;
  unsignedEnabled: boolean;
  voucherEmailOwner: string;
  webhook: boolean;
  submissions?: {
    authenticated: boolean;
    invoiceNumber?: string;
    customerId?: string;
    customerName?: string;
    email: string;
    phone?: string;
    received: number;
    amountMinor?: number;
    currency?: string;
    paymentStatus?: string;
    paidAt?: string;
  }[];
  events: { id: string; created_at: string; detail: { result: string; status: number; elapsedMs: number } }[];
};
type Report = {
  id: string;
  name: string;
  adjustment: number;
  discount: number;
  held: number;
  paid: number;
  payable: number;
};
export function Integrations({ api }: { api: Api }) {
  const [data, set] = useState<IntegrationStatus>(),
    [error, fail] = useState(''),
    [query, search] = useState(''),
    [limit, show] = useState(10);
  useEffect(() => {
    api('/admin/integrations')
      .then(set)
      .catch((e) => fail(e.message));
  }, [api]);
  if (!data) return <p role="status">{error || 'Loading integration status…'}</p>;
  const exceptions = (data.submissions ?? []).filter((r) => !r.authenticated || !r.invoiceNumber);
  const rows = exceptions.filter((r) =>
    [r.customerName, r.email, r.phone, r.customerId, r.invoiceNumber]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  return (
    <div className="panel padded">
      <h2>Upmind v{data.apiVersion ?? 1}</h2>
      <p style={{ overflowWrap: 'anywhere' }}>
        POST{' '}
        {data.apiVersion === 2 ? '/api/integrations/upmind/v2/vouchers' : '/api/integrations/upmind/vouchers'}
      </p>
      {data.submissions && (
        <section style={{ overflowWrap: 'anywhere' }}>
          <h3>Customer sync</h3>
          <p>
            Signed sync · {data.configured ? 'Enabled' : 'Disabled'} &nbsp; / &nbsp; Unsigned submissions ·{' '}
            {data.unsignedEnabled ? 'Open' : 'Closed'}
          </p>

          <p>
            Customer sync requires an email and has no payment minimum. Anyone can send unsigned records while
            that inbox is open.
          </p>
          <p>
            Signed submissions with invoice numbers go to <a href="#requests">Requests</a> for manual
            approval.{' '}
          </p>
          <h4>Unsigned or missing an invoice · last seven days</h4>
          {exceptions.length > 0 && (
            <label>
              Search submissions
              <input
                type="search"
                value={query}
                placeholder="Customer, email, phone or invoice"
                onChange={(e) => {
                  search(e.target.value);
                  show(10);
                }}
              />
            </label>
          )}
          {!rows.length && (
            <p>{query ? 'No matching submissions.' : 'No incomplete or unsigned submissions.'}</p>
          )}
          {rows.slice(0, limit).map((r) => (
            <details key={JSON.stringify(r)}>
              <summary>
                {r.authenticated === true ? 'Signature verified' : 'Unverified'} ·{' '}
                {date(new Date(r.received * 1000).toISOString(), true)} · {r.customerName || r.email} ·{' '}
                {r.invoiceNumber || 'No invoice'}
              </summary>
              <Facts
                items={[
                  ['Customer ID', r.customerId],
                  ['Email', r.email],
                  ['Phone', r.phone],
                  ['Invoice', r.invoiceNumber],
                  ['Amount in minor units', r.amountMinor == null ? null : `${r.amountMinor} ${r.currency}`],
                  ['Reported status', r.paymentStatus],
                  ['Payment time', r.paidAt],
                ]}
              />
            </details>
          ))}
          {rows.length > limit && (
            <button className="secondary" onClick={() => show(limit + 10)}>
              Show more
            </button>
          )}
        </section>
      )}
      <h3>Voucher issuance</h3>
      <Facts
        items={[
          ['Workspace', 'Test only'],
          ['Signed invoice intake', data.configured ? 'Enabled' : 'Disabled'],
          ['Voucher email', data.voucherEmailOwner === 'app' ? 'Campaign app' : 'Upmind'],
          ['Redemption webhook', data.webhook ? 'HTTPS for new invoices' : 'Local simulation'],
        ]}
      />
      <h3>Recent issuance requests</h3>
      <p>View webhook attempts and retries under Deliveries.</p>
      {data.events.map((r) => (
        <p key={r.id}>
          {date(r.created_at, true)} · HTTP {r.detail.status} · {clean(r.detail.result)} ·{' '}
          {r.detail.elapsedMs} ms
        </p>
      ))}
      {!data.events.length && <p>No issuance requests recorded yet.</p>}
    </div>
  );
}

export function Reports({ api }: { api: Api }) {
  const [from, start] = useState(''),
    [to, end] = useState(''),
    [rows, set] = useState<Report[]>([]),
    [selected, select] = useState<Report | null>(),
    [error, fail] = useState(''),
    [loading, wait] = useState(true);
  const params = new URLSearchParams({ ...(from ? { from } : {}), ...(to ? { to } : {}) });
  const query = params.toString();
  useEffect(() => {
    let active = true;
    wait(true);
    fail('');
    set([]);
    api(`/admin/reports?${query}`)
      .then((items) => {
        if (active) set(items);
      })
      .catch((e) => {
        if (active) fail(e.message);
      })
      .finally(() => {
        if (active) wait(false);
      });
    return () => {
      active = false;
    };
  }, [api, query]);
  return (
    <div className="panel">
      <div className="tableTools">
        <label>
          From · Dhaka
          <input type="date" max={to} value={from} onChange={(e) => start(e.target.value)} />
        </label>
        <label>
          Through · Dhaka
          <input type="date" min={from} value={to} onChange={(e) => end(e.target.value)} />
        </label>
        {rows.length > 0 && <a href={`/api/history/export?${query}`}>Download transactions CSV</a>}
      </div>
      {error && <p role="alert">{error}</p>}
      <AdminTable
        title="Settlement report"
        loading={loading}
        rows={rows}
        select={select}
        columns={['Partner', 'Discount', 'On hold', 'Paid', 'Outstanding'].map((label, i) => ({
          label,
          right: i > 0,
        }))}
        cells={(r) => [
          r.name,
          money(r.discount),
          money(r.held),
          money(r.paid),
          money(+r.payable + +r.adjustment - +r.paid),
        ]}
      />
      {selected && (
        <Modal title={selected.name} close={() => select(undefined)}>
          <Facts
            items={Object.entries({
              face: 'Voucher face value',
              bill: 'Bills',
              discount: 'Discount',
              due: 'Customer paid',
              forfeited: 'Forfeited',
              held: 'Pending verification',
              payable: 'Original payable',
              adjustment: 'Adjustments',
              paid: 'Partner paid',
            }).map(([k, v]) => [v, money(Number(selected[k as keyof Report]))])}
          />
          <p>Outstanding includes receipt holds and signed adjustments.</p>
        </Modal>
      )}
    </div>
  );
}
