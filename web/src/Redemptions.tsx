import { useEffect, useId, useState } from 'react';
import {
  ChartNoAxesColumn,
  Check,
  Copy,
  Download,
  ReceiptText,
  Search,
  TicketCheck,
  Wallet,
  ChevronDown,
} from 'lucide-react';
import { AdminTable, Facts, Modal, Pager, type Column } from './AdminTable';
import { type Api, date, initials, money, Status } from './AdminShared';
import { Adjustment } from './Adjustment';

const base = { partnerId: '', branchId: '', campaignId: '', from: '', to: '', receipt: '', payout: '' };
type Option = { id: string; name: string };
type Directory = {
  partners: Option[];
  branches: (Option & { partner_id: string; code: string })[];
  campaigns: Option[];
};
const receipts = [
  { id: 'approved', name: 'Approved' },
  { id: 'submitted', name: 'In review' },
  { id: 'missing', name: 'Missing' },
  { id: 'disputed', name: 'Disputed' },
  { id: 'rejected', name: 'Rejected' },
  { id: 'resubmission_required', name: 'Resubmission required' },
];
const payouts = ['Unallocated', 'Reserved', 'Approved', 'Paid'].map((name) => ({
  id: name.toLowerCase(),
  name,
}));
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

function SearchFilter({
  label,
  placeholder,
  options,
  value,
  select,
}: {
  label: string;
  placeholder: string;
  options: Option[];
  value: string;
  select: (id: string) => void;
}) {
  const id = useId();
  const [term, setTerm] = useState<string | null>(null);
  const [index, setIndex] = useState(0);
  const open = term !== null;
  const matches = options.filter((o) => o.name.toLowerCase().includes(term?.trim().toLowerCase() ?? ''));
  const choices = term?.trim() ? matches : [{ id: '', name: placeholder }, ...options];
  const active = Math.min(index, choices.length - 1);
  useEffect(() => {
    if (open) document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active, id, term]);
  function choose(option: Option) {
    select(option.id);
    setTerm(null);
  }
  return (
    <div className="reviewPicker">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
        autoComplete="off"
        placeholder={placeholder}
        value={term ?? options.find((o) => o.id === value)?.name ?? ''}
        onFocus={() => {
          setTerm('');
          setIndex(0);
        }}
        onClick={() => {
          if (!open) {
            setTerm('');
            setIndex(0);
          }
        }}
        onBlur={() => setTerm(null)}
        onChange={(e) => {
          setTerm(e.target.value);
          setIndex(0);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            setTerm(null);
          }
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            if (!open) {
              setTerm('');
              setIndex(0);
            } else
              setIndex(Math.max(0, Math.min(choices.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1))));
          }
          if (e.key === 'Enter' && open && choices[active]) {
            e.preventDefault();
            choose(choices[active]);
          }
        }}
      />
      <ChevronDown aria-hidden="true" />
      {open && (
        <div id={`${id}-list`} role="listbox" aria-label={label}>
          {choices.map((option, i) => (
            <div
              key={option.id}
              id={`${id}-${i}`}
              role="option"
              aria-selected={value === option.id}
              data-active={i === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(option)}
            >
              {option.name}
            </div>
          ))}
          {!choices.length && <div role="status">No matches</div>}
        </div>
      )}
    </div>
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
    [directory, setDirectory] = useState<Directory | null>(null),
    [directoryError, setDirectoryError] = useState(false);
  useEffect(() => {
    let active = true;
    api('/admin/redemption-options')
      .then((d) => {
        if (active) setDirectory(d);
      })
      .catch(() => {
        if (active) setDirectoryError(true);
      });
    return () => {
      active = false;
    };
  }, [api]);
  function update(change: Partial<typeof base>) {
    setFilters((old) => ({ ...old, ...change }));
    setPage(1);
  }
  const partners = new Map(directory?.partners.map((o) => [o.id, o.name]));
  const branches = (directory?.branches ?? [])
    .filter((o) => !filters.partnerId || filters.partnerId === o.partner_id)
    .map((o) => ({
      id: o.id,
      name: [o.name, o.code, filters.partnerId ? '' : partners.get(o.partner_id)].filter(Boolean).join(' · '),
    }));
  const [page, setPage] = useState(1),
    [size, setSize] = useState(10),
    [sort, setSort] = useState('date'),
    [desc, setDesc] = useState(true);
  const [dialog, setDialog] = useState<'totals' | Visit | null>(null),
    [revision, setRevision] = useState(0);
  const [data, setData] = useState<Results>({ items: [], total: 0, totals: {} }),
    [error, setError] = useState(''),
    [loading, setLoading] = useState(true);
  const advanced = Object.entries(filters).filter(([, v]) => v);
  const params = new URLSearchParams({
    ...Object.fromEntries(advanced),
    search: search.trim(),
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

          <button className="quiet" disabled={!advanced.length && !search} onClick={clear}>
            Clear all
          </button>
        </div>
        {directoryError && (
          <p role="alert" className="error">
            Could not load filter options. Refresh to retry.
          </p>
        )}
        <div className="reviewFields">
          <SearchFilter
            label="Partner"
            placeholder="All partners"
            options={directory?.partners ?? []}
            value={filters.partnerId}
            select={(partnerId) =>
              update({
                partnerId,
                branchId:
                  !partnerId ||
                  directory?.branches.some((o) => o.id === filters.branchId && o.partner_id === partnerId)
                    ? filters.branchId
                    : '',
              })
            }
          />
          <SearchFilter
            label="Branch"
            placeholder="All branches"
            options={branches}
            value={filters.branchId}
            select={(branchId) => update({ branchId })}
          />
          <SearchFilter
            label="Campaign"
            placeholder="All campaigns"
            options={directory?.campaigns ?? []}
            value={filters.campaignId}
            select={(campaignId) => update({ campaignId })}
          />
          <SearchFilter
            label="Receipt status"
            placeholder="All receipts"
            options={receipts}
            value={filters.receipt}
            select={(receipt) => update({ receipt })}
          />
          <SearchFilter
            label="Payout status"
            placeholder="All payouts"
            options={payouts}
            value={filters.payout}
            select={(payout) => update({ payout })}
          />
          <label>
            From date (Dhaka)
            <input
              type="date"
              value={filters.from}
              max={filters.to || undefined}
              onChange={(e) => {
                if (e.target.validity.valid) update({ from: e.target.value });
              }}
            />
          </label>
          <label>
            Through date (Dhaka)
            <input
              type="date"
              value={filters.to}
              min={filters.from || undefined}
              onChange={(e) => {
                if (e.target.validity.valid) update({ to: e.target.value });
              }}
            />
          </label>
        </div>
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
