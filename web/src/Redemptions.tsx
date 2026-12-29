import { useEffect, useState } from 'react';
import {
  ChartNoAxesColumn,
  Check,
  Copy,
  Download,
  ReceiptText,
  Search,
  TicketCheck,
  Wallet,
  X,
} from 'lucide-react';
import { AdminTable, Facts, Modal, Pager, type Column } from './AdminTable';
import { type Api, date, initials, money, Status } from './AdminShared';
import { Adjustment } from './Adjustment';

const base = {
  partner: '',
  branch: '',
  campaign: '',
  minBill: '',
  maxBill: '',
  from: '',
  to: '',
  billBand: 'all',
};
type Filters = typeof base;
export type Visit = {
  id: string;
  reference: string;
  customer_email: string;
  customer_phone: string;
  verified_phone: number;
  voucher_code: string;
  pos_code: string;
  customer_name: string;
  partner_name: string;
  outlet_name: string;
  campaign_name: string;
  created_at: string;
  invoice_number: string;
  receipt_status: string;
  receipt_id: string | null;
  payout_status: string;
  bill_poisha: number;
  discount_poisha: number;
  forfeited_poisha: number;
  face_poisha: number;
  due_poisha: number;
  payable_poisha: number;
  paid_poisha: number;
  adjustment_poisha: number;
  transfer_date: string | null;
};
type Results = { items: Visit[]; total: number; totals: Record<string, number> };
const columns: Column[] = [
  { label: 'Customer', width: '19%' },
  { label: 'Partner / Branch', sort: 'partner', width: '17%' },
  { label: 'Date & time', sort: 'date', width: '13%' },
  { label: 'Bill', right: true, sort: 'bill', width: '9%' },
  { label: 'Discount', right: true, sort: 'discount', width: '11%' },
  { label: 'Receipt' },
  { label: 'Payout' },
];
const measures = [
  { key: 'total', name: 'Redemptions', icon: TicketCheck },
  { key: 'bill', name: 'Total billed', icon: ReceiptText },
  { key: 'discount', name: 'Voucher discount', icon: Wallet },
  { key: 'due', name: 'Customer paid', icon: ChartNoAxesColumn },
];
function FilterForm({ value, apply }: { value: Filters; apply: (filters: Filters) => void }) {
  const [draft, setDraft] = useState(value);
  const invalid =
    draft.from && draft.to && draft.from > draft.to
      ? 'Choose an end date on or after the start date.'
      : draft.minBill && draft.maxBill && Number(draft.minBill) > Number(draft.maxBill)
        ? 'The maximum bill must cover the minimum.'
        : '';
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!invalid) apply(draft);
      }}
    >
      <div className="reviewFields">
        {(['from', 'to', 'partner', 'branch', 'minBill', 'maxBill'] as const).map((key, i) => (
          <label key={key}>
            {
              [
                'From date (Dhaka)',
                'Through date (Dhaka)',
                'Partner',
                'Branch',
                'Minimum bill (BDT)',
                'Maximum bill (BDT)',
              ][i]
            }
            <input
              type={i < 2 ? 'date' : 'text'}
              maxLength={120}
              {...(i >= 4 ? { inputMode: 'decimal', pattern: '[0-9]{1,9}([.][0-9]{1,2})?' } : {})}
              value={draft[key]}
              onChange={(e) => setDraft({ ...draft, [key]: e.target.value })}
            />
          </label>
        ))}
        <label>
          Campaign
          <input
            maxLength={120}
            value={draft.campaign}
            onChange={(e) => setDraft({ ...draft, campaign: e.target.value })}
          />
        </label>
        <label>
          Bill amount
          <select value={draft.billBand} onChange={(e) => setDraft({ ...draft, billBand: e.target.value })}>
            <option value="all">All amounts</option>
            <option value="below500">Below ৳500</option>
            <option value="equal500">Exactly ৳500</option>
            <option value="above500">Above ৳500</option>
          </select>
        </label>
      </div>
      {invalid && (
        <p className="error" role="alert">
          {invalid}
        </p>
      )}
      <div className="reviewActions">
        <button className="quiet" type="button" onClick={() => setDraft(base)}>
          Reset fields
        </button>
        <button disabled={!!invalid}>Apply filters</button>
      </div>
    </form>
  );
}
export function RedemptionDetail({ r, api, refresh }: { r: Visit; api: Api; refresh: () => void }) {
  const [copy, setCopy] = useState('');
  async function copyRef() {
    try {
      await navigator.clipboard.writeText(r.reference);
      setCopy('Copied');
    } catch {
      setCopy('Select the reference to copy it.');
    }
  }
  return (
    <>
      <div className="identity">
        <span className="avatar">{initials(r.customer_name)}</span>
        <div>
          <strong>{r.customer_name}</strong>
          <small>{date(r.created_at, true)} · Dhaka</small>
        </div>
      </div>
      <div className="refLine">
        <code>{r.reference}</code>
        <button className="iconBtn" onClick={copyRef} aria-label="Copy reference">
          {copy === 'Copied' ? <Check /> : <Copy />}
        </button>
      </div>
      <small role="status">{copy}</small>
      <Facts
        items={[
          ['Email', r.customer_email],
          [
            'Phone',
            r.customer_phone ? r.customer_phone + (r.verified_phone ? ' · verified' : ' · unverified') : '—',
          ],
        ]}
      />
      <h3>Voucher and visit</h3>
      <Facts
        items={[
          ['Voucher code', r.voucher_code || r.pos_code],
          ...(r.pos_code && r.voucher_code && r.pos_code !== r.voucher_code
            ? [['POS voucher code', r.pos_code] as [string, string]]
            : []),
          ['Invoice', r.invoice_number],
          ['Campaign', r.campaign_name],
          ['Partner', r.partner_name],
          ['Branch', r.outlet_name],
        ]}
      />
      <h3>Bill breakdown</h3>
      <div className="splitBill">
        {[
          ['Bill', r.bill_poisha],
          ['Discount', r.discount_poisha],
          ['Customer paid', r.due_poisha],
        ].map(([k, v]) => (
          <div key={k}>
            <small>{k}</small>
            <strong>{money(+v)}</strong>
          </div>
        ))}
      </div>
      <Facts
        items={[
          ...(r.face_poisha !== r.discount_poisha
            ? [['Voucher value', money(r.face_poisha)] as [string, string]]
            : []),
          ...(r.forfeited_poisha > 0 ? [['Forfeited', money(r.forfeited_poisha)] as [string, string]] : []),
        ]}
      />
      <h3>Receipt and settlement</h3>
      <Facts
        items={[
          [
            'Receipt',
            <>
              {r.receipt_id && (
                <a href={`/api/admin/receipts/${r.receipt_id}/image`} target="_blank" rel="noreferrer">
                  View receipt ↗{' '}
                </a>
              )}
              <Status value={r.receipt_status} />
            </>,
          ],
          ['Payout', <Status value={r.payout_status} />],
          ...(r.payable_poisha !== r.discount_poisha || r.adjustment_poisha
            ? [['Original payable', money(r.payable_poisha)] as [string, string]]
            : []),
          ...(r.paid_poisha || r.payout_status === 'paid'
            ? [['Partner paid', money(r.paid_poisha)] as [string, string]]
            : []),
          ...(r.adjustment_poisha ? [['Adjustments', money(r.adjustment_poisha)] as [string, string]] : []),
        ]}
      />
      {r.transfer_date && <p>Transfer date · {r.transfer_date}</p>}
      {r.payout_status === 'paid' && <Adjustment api={api} id={r.id} refresh={refresh} />}
    </>
  );
}
export function Redemptions({ api }: { api: Api }) {
  const [filters, setFilters] = useState(base),
    [search, setSearch] = useState(() => location.hash.match(/^#redemptions\/([0-9a-f-]{36})$/i)?.[1] ?? ''),
    [receipt, setReceipt] = useState('all'),
    [payout, setPayout] = useState('all');
  const [page, setPage] = useState(1),
    [size, setSize] = useState(10),
    [sort, setSort] = useState('date'),
    [desc, setDesc] = useState(true);
  const [dialog, setDialog] = useState<'totals' | Visit | null>(null),
    [revision, setRevision] = useState(0);
  const [data, setData] = useState<Results>({ items: [], total: 0, totals: {} }),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true);
  const advanced = Object.entries(filters).filter(([key, v]) => v.trim() && v !== base[key as keyof Filters]);
  const params = new URLSearchParams({
    ...Object.fromEntries(advanced),
    search: search.trim(),
    payout,
    receipt,
    sort,
    direction: desc ? 'desc' : 'asc',
  });
  const query = params.toString();
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    const timer = setTimeout(
      () => {
        api(`/history?${query}&page=${page}&size=${size}`)
          .then((d) => {
            if (alive) {
              setData(d);
              if (search && location.hash === `#redemptions/${search}`) {
                setDialog(d.items.find((visit: Visit) => visit.id === search) ?? null);
                history.replaceState(null, '', '#redemptions');
                setSearch('');
              }
            }
          })
          .catch((e) => {
            if (alive) {
              setError(e.message);
              setData({ items: [], total: 0, totals: {} });
            }
          })
          .finally(() => {
            if (alive) setLoading(false);
          });
      },
      search ? 180 : 0,
    );
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query, page, size, api, revision]);
  const t = data.totals;
  const close = () => setDialog(null);
  const clear = () => {
    setFilters(base);
    setSearch('');
    setReceipt('all');
    setPayout('all');
    setPage(1);
  };
  return (
    <>
      <div className="titleRow">
        <h1>Redemptions</h1>
        <div className="tools">
          <button className="quiet" disabled={!data.total || loading} onClick={() => setDialog('totals')}>
            <ChartNoAxesColumn />
            Summary
          </button>
          <a className="exportCsv" href={`/api/history/export?${query}`}>
            <Download />
            Export CSV
          </a>
        </div>
      </div>
      <div className="panel rollup">
        {measures.map(({ name, key, icon: Icon }) => (
          <div key={key}>
            <i>
              <Icon />
            </i>
            <div>
              <small>{name}</small>
              <strong>
                {loading && !data.total
                  ? '—'
                  : key === 'total'
                    ? data.total.toLocaleString()
                    : money(t[key] ?? 0)}
              </strong>
            </div>
          </div>
        ))}
      </div>
      <div className="panel ledger">
        <div className="tableTools">
          <div className="search">
            <Search />
            <input
              aria-label="Search redemptions"
              placeholder="Customer, voucher, invoice or reference…"
              type="search"
              maxLength={120}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <select
            aria-label="Receipt status"
            value={receipt}
            onChange={(e) => {
              setReceipt(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All receipts</option>
            <option value="approved">Approved</option>
            <option value="submitted">In review</option>
            <option value="missing">Missing</option>
            <option value="disputed">Disputed</option>
            <option value="rejected">Rejected</option>
            <option value="resubmission_required">Resubmission required</option>
          </select>
          <select
            aria-label="Payout status"
            value={payout}
            onChange={(e) => {
              setPayout(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All payouts</option>
            <option value="unallocated">Unallocated</option>
            <option value="reserved">Reserved</option>
            <option value="approved">Approved</option>
            <option value="paid">Paid</option>
          </select>
        </div>
        <FilterForm
          key={JSON.stringify(filters)}
          value={filters}
          apply={(f) => {
            setFilters(f);
            setPage(1);
          }}
        />
        {!!(advanced.length || search || receipt !== 'all' || payout !== 'all') && (
          <div className="filterTags">
            {advanced.map(([k, v]) => (
              <button
                key={k}
                onClick={() => {
                  setFilters({ ...filters, [k]: base[k as keyof Filters] });
                  setPage(1);
                }}
              >
                {k.replace(/([A-Z])/g, ' $1')} · {v}
                <X />
              </button>
            ))}
            <button onClick={clear}>Clear all</button>
          </div>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="mobileSort">
          <label>
            Sort by
            <select
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                setPage(1);
              }}
            >
              {columns
                .filter((c) => c.sort)
                .map((c) => (
                  <option key={c.sort} value={c.sort}>
                    {c.label}
                  </option>
                ))}
            </select>
          </label>
          <button
            className="quiet"
            onClick={() => {
              setDesc(!desc);
              setPage(1);
            }}
          >
            {desc ? 'Descending' : 'Ascending'}
          </button>
        </div>
        <AdminTable
          title="Redemptions"
          rows={data.items}
          columns={columns}
          select={setDialog}
          loading={loading}
          sort={sort}
          desc={desc}
          onSort={(k) => {
            setSort(k);
            setDesc(k === sort ? !desc : k !== 'partner');
            setPage(1);
          }}
          cells={(r, i) => [
            <div className="person">
              <span className={`avatar av${i % 4}`}>{initials(r.customer_name)}</span>
              <div>
                <strong>{r.customer_name}</strong>
                <small title={r.reference}>{r.pos_code}</small>
              </div>
            </div>,
            <>
              <strong>{r.partner_name}</strong>
              <small>{r.outlet_name}</small>
            </>,
            <>
              {date(r.created_at)}
              <small>
                {new Date(r.created_at).toLocaleTimeString('en-GB', {
                  hour: '2-digit',
                  minute: '2-digit',
                  timeZone: 'Asia/Dhaka',
                })}
              </small>
            </>,
            money(r.bill_poisha),
            <>
              {money(r.discount_poisha)}
              <small>Paid {money(r.due_poisha)}</small>
            </>,
            <Status value={r.receipt_status} />,
            <Status value={r.payout_status} />,
          ]}
        />
        <div className="ledgerFooter">
          <label>
            Rows
            <select
              value={size}
              onChange={(e) => {
                setSize(+e.target.value);
                setPage(1);
              }}
            >
              {[10, 20, 50].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <Pager page={page} size={size} total={data.total} onPage={setPage} />
        </div>
      </div>
      {dialog === 'totals' ? (
        <Modal title="Redemption summary" close={close}>
          <p>All {data.total.toLocaleString()} matching redemptions · BDT</p>
          <Facts
            items={Object.entries({
              face: 'Voucher face value',
              bill: 'Total billed',
              discount: 'Discount',
              due: 'Customer paid',
              forfeited: 'Forfeited',
              payable: 'Original payable',
              held: 'Held for receipts',
              paid: 'Partner paid',
              adjustment: 'Adjustments',
            }).map(([k, v]) => [v, money(t[k])])}
          />
          <div className="balance">
            Outstanding including holds <strong>{money(+t.payable + +t.adjustment - +t.paid)}</strong>
          </div>
        </Modal>
      ) : (
        dialog && (
          <Modal title="Redemption details" close={close}>
            <RedemptionDetail
              r={dialog}
              api={api}
              refresh={() => {
                close();
                setRevision((n) => n + 1);
              }}
            />
          </Modal>
        )
      )}
    </>
  );
}
