import { AdminTable, Modal } from './AdminTable';
import { RedemptionDetail } from './Redemptions';
import { type Api } from './AdminShared';
import { useState } from 'react';
import { ArrowRight, Ticket, TicketCheck, Wallet, Users } from 'lucide-react';
import { money, Status, initials, date } from './AdminShared';

const forest = '#09533e',
  green = '#38b883';
const stats = [
  { name: 'Vouchers issued', field: 'issued', icon: Ticket, tone: forest, to: 'Vouchers' },
  { name: 'Redemptions', field: 'redeemed', icon: TicketCheck, tone: green, to: 'Redemptions' },
  { name: 'Discount value', field: 'discount', icon: Wallet, tone: '#327b56', to: 'Redemptions' },
  { name: 'New customers', field: 'customers', icon: Users, tone: '#44816b', to: 'Customers' },
];
function path(values: number[], max: number) {
  const step = 600 / (values.length - 1);
  let d = `M0 ${200 - (200 * values[0]) / max}`;
  for (let i = 1; i < values.length; i++) {
    const x = (i - 0.5) * step;
    d += ` C${x} ${200 - (200 * values[i - 1]) / max} ${x} ${200 - (200 * values[i]) / max} ${i * step} ${200 - (200 * values[i]) / max}`;
  }
  return d;
}
function Series({
  values,
  max,
  color,
  id,
  mini = false,
}: {
  values: number[];
  max: number;
  color: string;
  id: string;
  mini?: boolean;
}) {
  const d = path(values, max);
  return (
    <svg
      className={mini ? 'spark' : 'series'}
      viewBox="0 0 600 200"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor={color} stopOpacity=".22" />
          <stop offset="1" stopColor={color} stopOpacity=".01" />
        </linearGradient>
      </defs>
      <path d={`${d} L600 200 L0 200 Z`} fill={`url(#${id})`} />
      <path
        d={d}
        fill="none"
        stroke={color}
        strokeWidth={mini ? 1.7 : 2.6}
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
function Activity({
  since,
  until,
  values,
}: {
  since: string;
  until: string;
  values: (field: string) => number[];
}) {
  const [hover, setHover] = useState<number | null>(null);
  const [hidden, setHidden] = useState('');
  const issued = values('issued'),
    redeemed = values('redeemed');
  const high = Math.max(
    4,
    ...(hidden === 'issued' ? [] : issued),
    ...(hidden === 'redeemed' ? [] : redeemed),
  );
  const unit = high > 40 ? 10 : high > 16 ? 5 : 1,
    max = Math.ceil(high / (4 * unit)) * 4 * unit;
  const start = Date.parse(since),
    length = Date.parse(until) - start;
  const fmt = (i: number, full = false) =>
    new Date(start + ((i + 1) * length) / 24).toLocaleString('en-GB', {
      timeZone: 'Asia/Dhaka',
      ...(full || length > 86400000 ? { day: 'numeric', month: 'short' } : {}),
      ...(full || length <= 86400000 ? { hour: '2-digit', minute: '2-digit' } : {}),
    });
  return (
    <div className="panel activity">
      <div className="panelHead">
        <h2>Voucher activity</h2>
        <div className="legend">
          {['issued', 'redeemed'].map((k, i) => (
            <button key={k} aria-pressed={hidden !== k} onClick={() => setHidden(hidden === k ? '' : k)}>
              <i style={{ background: i ? green : forest }} />
              {i ? 'Redeemed' : 'Issued'}
            </button>
          ))}
        </div>
      </div>
      <div
        className="plot"
        tabIndex={0}
        aria-label="Vouchers by interval, Bangladesh time. Use arrow keys for values."
        onBlur={() => setHover(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
            setHover(Math.max(0, Math.min(23, (hover ?? 0) + (e.key === 'ArrowLeft' ? -1 : 1))));
          if (e.key === 'Escape') setHover(null);
        }}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect();
          setHover(Math.min(23, Math.max(0, Math.round(((e.clientX - box.left) / box.width) * 23))));
        }}
        onPointerLeave={() => setHover(null)}
      >
        {[0, 1, 2, 3, 4].map((i) => (
          <div key={i} className="gridLine" style={{ top: `${i * 25}%` }}>
            <span>{(max * (4 - i)) / 4}</span>
          </div>
        ))}
        {hidden !== 'issued' && <Series values={issued} max={max} color={forest} id="activity-issued" />}
        {hidden !== 'redeemed' && <Series values={redeemed} max={max} color={green} id="activity-redeemed" />}
        <div className="ticks">
          {[0, 5, 9, 14, 18, 23].map((i) => (
            <span key={i} style={{ left: `${(i / 23) * 100}%` }}>
              {fmt(i)}
            </span>
          ))}
        </div>
        {hover !== null && (
          <div className="cursor" style={{ left: `${(hover / 23) * 100}%` }}>
            <div role="status" style={hover > 11 ? { right: 5 } : { left: 5 }}>
              {fmt(hover, true)}
              <br />
              Issued · {issued[hover]}
              <br />
              Redeemed · {redeemed[hover]}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
export type DashboardData = {
  since: string;
  until: string;
  summary: Record<string, number>;
  tasks: Record<string, number>;
  statuses: { receipt_status: string; n: number }[];
  buckets: Record<string, number>[];
  recent: {
    id: string;
    customer: string;
    partner: string;
    branch: string;
    bill_poisha: number;
    discount_poisha: number;
    receipt: string;
    created_at: string;
  }[];
};
function ReceiptChart({ data }: { data: DashboardData }) {
  const total = Number(data.summary.redeemed);
  const legend = [
    ['approved', 'Approved', green],
    ['submitted', 'In review', forest],
    ['missing', 'Missing', '#ffb454'],
    ['disputed', 'Disputed', '#f27186'],
  ];
  let at = 0;
  const slices = legend.map(([key, label, color]) => {
    const n = Number(data.statuses.find((s) => s.receipt_status === key)?.n ?? 0);
    const start = at,
      part = total ? (n / total) * 100 : 0;
    at += part;
    return { key, label, color, n, start, part };
  });
  return (
    <div className="panel receiptsChart">
      <div className="panelHead">
        <h2>Receipt status</h2>
      </div>
      <div className="ringContent">
        <div className="ring">
          <svg viewBox="0 0 120 120" aria-hidden="true">
            <circle cx="60" cy="60" r="50" stroke="#edf4ef" />
            {slices
              .filter((s) => s.n)
              .map((s) => (
                <circle
                  key={s.key}
                  cx="60"
                  cy="60"
                  r="50"
                  stroke={s.color}
                  pathLength="100"
                  strokeDasharray={`${Math.max(s.part * 0.6, s.part - (s.part === 100 ? 0 : 0.65))} 100`}
                  strokeDashoffset={-s.start}
                />
              ))}
          </svg>
          <strong>{total.toLocaleString()}</strong>
          <small>Redemptions</small>
        </div>
        <div className="ringLabels">
          {slices.map((s) => (
            <div key={s.key}>
              <i style={{ background: s.color }} />
              {s.label}
              <b>{s.n}</b>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
export function Dashboard({ data, go, api }: { data: DashboardData; go: (page: string) => void; api: Api }) {
  const [selected, setSelected] = useState<import('./Redemptions').Visit | null>(),
    [error, setError] = useState('');
  async function show(id: string) {
    setError('');
    try {
      setSelected(await api(`/history/${id}/receipt-link`));
    } catch (e) {
      setError((e as Error).message);
    }
  }
  const values = (field: string) =>
    Array.from({ length: 24 }, (_, i) =>
      data.buckets.reduce(
        (n: number, row) => (Math.min(23, Number(row.bucket)) === i ? n + Number(row[field]) : n),
        0,
      ),
    );
  return (
    <>
      <section className="adminWorklist panel">
        <h2>Work queues</h2>
        <div>
          {[
            ['Requests', 'Voucher requests', 'requests'],
            ['Receipts', 'Receipts to verify', 'receipts'],
            ['Payouts', 'Payouts to approve', 'payouts'],
            ['Deliveries', 'Failed deliveries', 'deliveries'],
          ].map(([page, label, key]) => (
            <button key={page} onClick={() => go(page)}>
              <span>{label}</span>
              <strong>{Number(data.tasks?.[key] ?? 0)}</strong>
            </button>
          ))}
        </div>
      </section>
      <div className="kpis">
        {stats.map(({ field, name, tone, to, icon: Icon }) => {
          const series = values(field);
          return (
            <button className="panel metric" key={field} onClick={() => go(to)}>
              <span>
                <i style={{ background: `${tone}18`, color: tone }}>
                  <Icon />
                </i>
                {name}
              </span>
              <div>
                <strong>
                  {field === 'discount'
                    ? money(data.summary[field])
                    : Number(data.summary[field]).toLocaleString()}
                </strong>
                <Series values={series} max={Math.max(1, ...series)} color={tone} id={field} mini />
              </div>
            </button>
          );
        })}
      </div>
      <div className="charts">
        <Activity since={data.since} until={data.until} values={values} />
        <ReceiptChart data={data} />
      </div>
      <div className="panel recents">
        <div className="panelHead">
          <h2>Recent redemptions</h2>
          <button className="textBtn" onClick={() => go('Redemptions')}>
            View all <ArrowRight />
          </button>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <AdminTable
          title="Recent redemptions"
          rows={data.recent}
          select={(r) => show(r.id)}
          columns={[
            { label: 'Customer', width: '22%' },
            { label: 'Partner / Branch', width: '22%' },
            { label: 'Bill', right: true, width: '10%' },
            { label: 'Discount', right: true, width: '11%' },
            { label: 'Receipt', width: '15%' },
            { label: 'Date & time' },
          ]}
          cells={(r, i) => [
            <div className="person">
              <span className={`avatar av${i % 4}`}>{initials(r.customer)}</span>
              <strong>{r.customer}</strong>
            </div>,
            <>
              {r.partner}
              <small>{r.branch}</small>
            </>,
            money(r.bill_poisha),
            money(r.discount_poisha),
            <Status value={r.receipt} />,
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
          ]}
        />
        {selected && (
          <Modal title="Redemption details" close={() => setSelected(null)}>
            <RedemptionDetail api={api} r={selected} refresh={() => setSelected(null)} />
          </Modal>
        )}
      </div>
    </>
  );
}
