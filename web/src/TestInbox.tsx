import { useEffect, useState } from 'react';
import { Search, RefreshCw } from 'lucide-react';
import { AdminTable, Modal, Pager } from './AdminTable';
import { type Api, date, clean, Status } from './AdminShared';
type Message = {
  id: string;
  kind: string;
  recipient: string;
  template: string;
  message: string;
  state: string;
  created_at: string;
};
export function TestInbox({ api }: { api: Api }) {
  const [q, search] = useState(''),
    [page, move] = useState(1),
    [revision, reload] = useState(0);
  const [items, setItems] = useState<Message[]>([]),
    [total, count] = useState(0),
    [busy, wait] = useState(true);
  const [selected, select] = useState<Message>(),
    [error, fail] = useState('');
  useEffect(() => {
    let active = true;
    wait(true);
    fail('');
    const timer = setTimeout(
      () =>
        api(`/admin/inbox?${new URLSearchParams({ page: String(page), q })}`)
          .then((data) => {
            if (active) {
              setItems(data.items);
              count(data.total);
            }
          })
          .catch((e) => {
            if (active) {
              fail(e.message);
              setItems([]);
              count(0);
            }
          })
          .finally(() => {
            if (active) wait(false);
          }),
      150,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [q, page, api, revision]);
  return (
    <div className="panel">
      <p className="padded">
        Local previews include queued messages. Voucher emails include a coupon code. Sign-in codes arrive
        separately. Authenticator codes come from your authenticator app.
      </p>
      <div className="tableTools">
        <div className="search">
          <Search />
          <input
            aria-label="Search Test Inbox"
            placeholder="Recipient, invoice or template"
            type="search"
            maxLength={150}
            value={q}
            onChange={(e) => {
              move(1);
              search(e.target.value);
            }}
          />
        </div>
        <button
          className="quiet"
          onClick={() => {
            move(1);
            reload((n) => n + 1);
          }}
        >
          <RefreshCw />
          Refresh
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <AdminTable
        title="Test messages"
        rows={busy ? [] : items}
        loading={busy}
        select={select}
        columns={['Message', 'Recipient / invoice', 'Created · Dhaka', 'Status'].map((label) => ({ label }))}
        cells={(r) => [
          <>
            {clean(r.template ?? r.kind)}
            <small>{r.kind.toUpperCase()}</small>
          </>,
          r.recipient,
          date(r.created_at, true),
          <Status value={r.state} />,
        ]}
      />
      <Pager page={page} size={10} total={total} onPage={move} />
      {selected && (
        <Modal title={clean(selected.template ?? selected.kind)} close={() => select(undefined)}>
          <p className="wrap">
            {selected.recipient} · {date(selected.created_at, true)}
          </p>
          <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
            {selected.message || 'No preview available.'}
          </pre>
          {selected.template === 'ready_voucher' && <a href="/dashboard">Open dashboard</a>}
        </Modal>
      )}
    </div>
  );
}
