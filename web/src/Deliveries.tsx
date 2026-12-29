import { AdminTable, Modal } from './AdminTable';
import { Status } from './AdminShared';
import { useEffect, useState } from 'react';

import type { Api } from './AdminShared';
type Job = {
  confirmed?: boolean;
  recipient?: string;
  subject: string;
  transport: string;
  id: string;
  kind: string;
  state: string;
  attempts: number;
  next_run: string;
  lease_until: string;
  created_at: string;
  last_error: string | null;
  reference: string | null;
  refund_sync: string | null;
};
type Attempt = {
  attempt_no: number;
  started_at: string;
  outcome: string;
  http_status: number | null;
  retry_at: string | null;
};
const date = (value: string) => new Date(value).toLocaleString();

function external(job: Job) {
  return job.transport === 'BulkSMSBD' || job.transport === 'SMTP';
}
function label(job: Job) {
  if (job.confirmed) return 'receipt_confirmed';
  if (job.state !== 'delivered') return job.state;
  if (job.transport === 'Local') return 'local_inbox';
  return job.kind === 'sms' ? 'sms_submitted' : 'provider_accepted';
}
function Delivery({ job, api, refresh }: { job: Job; api: Api; refresh: () => void }) {
  const [history, setHistory] = useState<Attempt[] | null>(null);
  const [reason, setReason] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => setHistory(null), [job.attempts, job.state]);
  async function request(resend = false) {
    setBusy(true);
    setError('');
    try {
      const path = `/admin/deliveries/${job.id}`;
      if (resend) {
        await api(`${path}/resend`, { reason });
        refresh();
      } else setHistory(history ? null : await api(`${path}/attempts`));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="history wrap">
      <strong>
        {job.kind === 'upmind' ? 'Upmind' : job.kind.toUpperCase()} · <Status value={label(job)} />
      </strong>
      <p>
        {job.transport} · {job.recipient} · {job.subject}
      </p>
      <p>{job.reference ?? job.id}</p>
      {job.confirmed && <p>Receipt confirmed manually by an administrator.</p>}
      {!job.confirmed &&
        job.transport === 'BulkSMSBD' &&
        job.state === 'delivered' &&
        job.subject.endsWith('delivery test') && (
          <button
            disabled={busy}
            onClick={async () => {
              if (!window.confirm('Did you receive this specific test SMS on the phone?')) return;
              setBusy(true);
              try {
                await api(`/admin/deliveries/${job.id}/confirm-receipt`, {});
                refresh();
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            Confirm test SMS received
          </button>
        )}
      <p>
        {date(job.created_at)} · {job.attempts} of {external(job) ? 1 : 8} attempts
      </p>
      {job.state === 'pending' && <p>Next run {date(job.next_run)}</p>}
      {job.state === 'leased' && <p>Lease ends {date(job.lease_until)}</p>}
      {job.last_error && <p className="error">{job.last_error}</p>}
      {job.refund_sync && (
        <p>
          Refund restriction · {job.refund_sync}
          {job.refund_sync === 'failed' ? ' — contact billing support' : ''}
        </p>
      )}
      <button className="quiet" disabled={busy} aria-expanded={!!history} onClick={() => request()}>
        {history ? 'Hide attempts' : 'View attempts'}
      </button>
      {history &&
        (history.length ? (
          <ol>
            {history.map((a, i) => (
              <li key={i}>
                {date(a.started_at)} · Attempt {a.attempt_no} · {a.outcome}
                {a.http_status && ` HTTP ${a.http_status}`}
                {a.retry_at && ` · Retry ${date(a.retry_at)}`}
              </li>
            ))}
          </ol>
        ) : (
          <p>No recorded attempts.</p>
        ))}
      {job.last_error?.startsWith('BulkSMSBD 1032') && (
        <p>Ask BulkSMSBD to approve this server’s public outbound IP. Retry only after approval.</p>
      )}
      {!external(job) &&
        (job.state === 'failed' ||
          (job.state === 'pending' &&
            job.kind === 'sms' &&
            job.last_error?.startsWith('BulkSMSBD 1032') &&
            job.subject.includes('manual voucher'))) &&
        !/login otp|verify phone|verify shop phone|partner invitation/i.test(job.subject) && (
          <>
            <label>
              Resend reason
              <input maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            <button disabled={busy || reason.trim().length < 3} onClick={() => request(true)}>
              Retry delivery
            </button>
          </>
        )}
      {error && <p role="alert">{error}</p>}
    </article>
  );
}

export function Deliveries({ api }: { api: Api }) {
  const [search, setSearch] = useState(''),
    [query, setQuery] = useState(''),
    [state, setState] = useState('all'),
    [page, setPage] = useState(1),
    [revision, setRevision] = useState(0);
  const [data, setData] = useState<{ jobs: Job[]; more: boolean } | null>(null);
  const [open, setOpen] = useState<Job | null>(null);
  const [message, setMessage] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => {
      setQuery(search.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [search]);
  useEffect(() => {
    let active = true,
      running = false;
    async function poll() {
      if (running || document.hidden) return;
      running = true;
      try {
        const result = await api(
          `/admin/deliveries?state=${state}&page=${page}&q=${encodeURIComponent(query)}`,
        );
        if (!active) return;
        setData(result);
        if (open) {
          const status =
            result.jobs.find((item: Job) => item.id === open.id) ??
            (await api(`/admin/deliveries/${open.id}/status`));
          if (active) setOpen((old) => (old?.id === open.id ? { ...old, ...status } : old));
        }
      } catch (e) {
        if (active) setMessage((e as Error).message);
      } finally {
        running = false;
      }
    }
    void poll();
    const timer = setInterval(poll, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [api, state, page, query, revision, open?.id]);
  function refresh(message = '') {
    setMessage(message);
    setRevision((n) => n + 1);
  }
  return (
    <>
      <p>
        Refreshes every 5 seconds. SMS submitted means BulkSMSBD accepted the message. Confirm test receipt
        after checking your phone. Callback delivery alone cannot confirm a refund restriction.
      </p>
      <div className="deliveryTools">
        <label>
          Search deliveries
          <input
            type="search"
            placeholder="Email, phone, subject, provider or ID"
            maxLength={150}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
        <label>
          Delivery status
          <select
            value={state}
            onChange={(e) => {
              setPage(1);
              setState(e.target.value);
              setMessage('');
            }}
          >
            {['all', 'failed', 'pending', 'leased', 'delivered'].map((value) => (
              <option key={value} value={value}>
                {value === 'delivered' ? 'Completed' : value}
              </option>
            ))}
          </select>
        </label>
        <button
          onClick={async () => {
            setMessage('Processing…');
            try {
              const result = await api('/admin/deliveries/process', {});
              refresh(`Processed ${result.processed} due deliveries.`);
            } catch (e) {
              setMessage((e as Error).message);
            }
          }}
        >
          Process pending deliveries
        </button>
        <button className="quiet" onClick={() => refresh()}>
          Refresh deliveries
        </button>
      </div>
      <p role="status">
        {message || (!data ? 'Loading…' : !data.jobs.length ? 'No matching deliveries.' : '')}
      </p>
      <AdminTable
        title="Deliveries"
        rows={data?.jobs ?? []}
        loading={!data}
        columns={['Channel', 'Recipient', 'Subject', 'Created', 'Attempts', 'Status'].map((label) => ({
          label,
        }))}
        cells={(job) => [
          job.kind === 'upmind' ? 'Upmind' : `${job.kind.toUpperCase()} · ${job.transport}`,
          job.recipient ?? '—',
          job.subject,
          date(job.created_at),
          `${job.attempts} of ${external(job) ? 1 : 8}`,
          <Status value={label(job)} />,
        ]}
        select={setOpen}
      />
      {open && (
        <Modal title="Delivery details" close={() => setOpen(null)}>
          <Delivery
            job={open}
            api={api}
            refresh={() => {
              setOpen(null);
              refresh('Delivery updated.');
            }}
          />
        </Modal>
      )}
      <button disabled={page === 1} onClick={() => setPage(page - 1)}>
        Previous
      </button>
      <span> Page {page} </span>
      <button disabled={!data?.more} onClick={() => setPage(page + 1)}>
        Next
      </button>
    </>
  );
}
