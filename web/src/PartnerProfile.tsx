import { useEffect, useState } from 'react';
import { Status, type Api } from './AdminShared';
import { AdminTable, Modal, Pager } from './AdminTable';
import { ArrowLeft, Plus, Search } from 'lucide-react';

type Entry = {
  id: string;
  name: string;
  address?: string;
  code?: string;
  active?: number;
  admin_name: string;
  admin_email: string;
  admin_phone: string;
};
type Profile = Entry & { branches: Entry[] };
export function BranchOptions({ prefix = '' }: { prefix?: string }) {
  return (
    <>
      <label>
        Cashier PIN (optional)
        <input type="password" autoComplete="new-password" name={`${prefix}pin`} />
      </label>
      <label>
        Voucher availability
        <select name={`${prefix}publish`}>
          <option value="yes">All active and scheduled campaigns, including valid vouchers</option>
          <option value="no">Assign campaigns later</option>
        </select>
      </label>
    </>
  );
}
export function AdminContact({
  entry,
  prefix = '',
  branch = false,
}: {
  entry?: Entry;
  prefix?: string;
  branch?: boolean;
}) {
  return (
    <fieldset>
      <legend>{branch ? 'Branch administrator' : 'Partner administrator'}</legend>
      <p>
        Each email and Bangladesh mobile entered here can sign in by OTP for{' '}
        {branch ? 'this branch' : 'all active branches of this partner'}.
      </p>
      <label>
        Name
        <input name={`${prefix}admin_name`} maxLength={120} defaultValue={entry?.admin_name} />
      </label>
      <div className="coordinateFields">
        <label>
          Email
          <input
            name={`${prefix}admin_email`}
            type="email"
            maxLength={254}
            defaultValue={entry?.admin_email}
          />
        </label>
        <label>
          Phone
          <input name={`${prefix}admin_phone`} type="tel" maxLength={24} defaultValue={entry?.admin_phone} />
        </label>
      </div>
    </fieldset>
  );
}
export function PartnerProfile({
  id,
  api,
  changed,
  removed,
  payout,
}: {
  payout: () => void;
  id: string;
  api: Api;
  changed: () => void;
  removed: () => void;
}) {
  const [data, setData] = useState<Profile>(),
    [edit, setEdit] = useState<Entry | null>(),
    [confirm, setConfirm] = useState<Entry>(),
    [busy, wait] = useState(false),
    [error, fail] = useState(''),
    [note, notice] = useState('');
  const [query, setQuery] = useState(''),
    [filter, setFilter] = useState('all');
  const [page, setPage] = useState(1),
    [size, setSize] = useState(10);
  const [selected, select] = useState<Entry>();
  function close() {
    select(undefined);
    setEdit(undefined);
    setConfirm(undefined);
    fail('');
  }
  async function load() {
    setData(await api(`/admin/partners/${id}`));
  }
  useEffect(() => {
    load().catch((e) => fail(e.message));
  }, [id]);
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    wait(true);
    fail('');
    notice('');
    try {
      await fn();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  if (!data)
    return (
      <>
        <a href="#partners">Back to directory</a>
        <p role="status">{error || 'Loading partner…'}</p>
      </>
    );
  const partner = data;
  async function save(form: HTMLFormElement) {
    const fields = Object.fromEntries(new FormData(form));
    if (edit === null) {
      const added = await api('/admin/partner-outlets', { ...fields, partnerId: id });
      setQuery(added.code);
      setFilter('all');
      setPage(1);
    } else
      await api(`/admin/partners/${id}/directory`, {
        ...fields,
        action: 'edit',
        branchId: edit?.code ? edit.id : undefined,
      });
    close();
    changed();
    await load();
    notice('Saved.');
  }
  async function remove(entry: Entry) {
    await api(`/admin/partners/${id}/directory`, {
      action: 'remove',
      branchId: entry.code ? entry.id : undefined,
    });
    if (!entry.code) {
      removed();
      return;
    }
    close();
    changed();
    await load();
    notice('Branch removed.');
  }
  function contact(entry: Entry) {
    const branch = !!entry.code;
    const assigned = branch
      ? entry.active
        ? [entry.id]
        : []
      : partner.branches.filter((b) => b.active).map((b) => b.id);
    return (
      <div>
        <small>{branch ? 'Branch administrator' : 'Partner administrator'}</small>
        <p>
          {[entry.admin_name, entry.admin_email, entry.admin_phone].filter(Boolean).join(' · ') ||
            'No contact added'}
        </p>
        {entry.admin_email && assigned.length > 0 && (
          <button
            className="quiet"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await api('/admin/partner-invitations', {
                  name: entry.admin_name || entry.admin_email,
                  email: entry.admin_email,
                  outletIds: assigned,
                  managesBusiness: !branch,
                });
                close();
                notice(
                  `Invitation queued for ${entry.admin_email}. Expires in 48 hours. Track it under Team access.`,
                );
                window.scrollTo(0, 0);
              })
            }
          >
            {branch ? 'Invite branch administrator' : 'Invite partner administrator'}
          </button>
        )}
      </div>
    );
  }
  const active = partner.branches.filter((b) => b.active).length;
  const matches = partner.branches.filter((b) => {
    if (filter !== 'all' && Boolean(b.active) !== (filter === 'active')) return false;
    return [b.name, b.address, b.code, b.admin_name, b.admin_phone, b.admin_email]
      .join(' ')
      .toLowerCase()
      .includes(query.trim().toLowerCase());
  });
  const current = Math.min(page, Math.max(1, Math.ceil(matches.length / size)));
  const visible = matches.slice((current - 1) * size, current * size);
  const dialog = confirm || edit !== undefined || selected;
  const feedback = error && (
    <p className="error" role="alert">
      {error}
    </p>
  );
  return (
    <div className="brandProfile">
      <a href="#partners" className="directoryReturn">
        <ArrowLeft size={16} />
        Back to directory
      </a>
      <div className="panel padded partnerSummary">
        <div>
          <h2>{partner.name}</h2>
          {contact(partner)}
        </div>
        <div className="profileActions">
          <button onClick={() => setEdit(partner)}>Edit partner</button>
          <button className="quiet" onClick={payout}>
            New partner payout
          </button>
          <button className="quiet" onClick={() => setConfirm(partner)}>
            Remove partner
          </button>
        </div>
      </div>
      {!dialog && feedback}
      {note && <p role="status">{note}</p>}
      <div className="panel">
        <div className="panelHead">
          <div>
            <h2>Branches ({partner.branches.length})</h2>
            <small>
              {active} active · {partner.branches.length - active} inactive
            </small>
          </div>
          <button onClick={() => setEdit(null)}>
            <Plus />
            Add branch
          </button>
        </div>
        <div className="tableTools">
          <div className="search">
            <Search />
            <input
              aria-label="Search partner branches"
              type="search"
              placeholder="Name, area, code or contact"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <select
            aria-label="Branch status"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(1);
            }}
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
          <select
            aria-label="Branches per page"
            value={size}
            onChange={(e) => {
              setSize(Number(e.target.value));
              setPage(1);
            }}
          >
            {[10, 25, 50].map((n) => (
              <option key={n} value={n}>
                {n} per page
              </option>
            ))}
          </select>
          {(query || filter !== 'all') && (
            <button
              className="quiet"
              onClick={() => {
                setQuery('');
                setFilter('all');
                setPage(1);
              }}
            >
              Clear filters
            </button>
          )}
        </div>
        <AdminTable
          title="Partner branches"
          rows={visible}
          select={select}
          action="View branch"
          columns={[
            { label: 'Branch', width: '34%' },
            { label: 'Code' },
            { label: 'Administrator' },
            { label: 'Status' },
          ]}
          cells={(b) => [
            <>
              <strong>{b.name}</strong>
              <small>{b.address}</small>
            </>,
            b.code,
            <>
              {b.admin_name || b.admin_email || 'Unassigned'}
              <small>{b.admin_phone}</small>
            </>,
            <Status value={b.active ? 'active' : 'inactive'} />,
          ]}
        />
        <Pager
          total={matches.length}
          size={size}
          page={current}
          onPage={(n) => {
            setPage(n);
            document.querySelector('.brandProfile .panelHead')?.scrollIntoView({ block: 'center' });
          }}
        />
      </div>
      {dialog && (
        <Modal
          busy={busy}
          close={close}
          title={
            confirm
              ? `Remove ${confirm.name}?`
              : edit === null
                ? 'Add branch'
                : edit
                  ? `Edit ${edit.name}`
                  : (selected?.name ?? '')
          }
        >
          {feedback}
          {confirm ? (
            <>
              <p>
                {confirm.code
                  ? 'This branch will close for redemptions.'
                  : 'This closes all branches for redemptions.'}{' '}
                Existing receipts and settlements remain available.
              </p>
              <button disabled={busy} onClick={() => run(() => remove(confirm))}>
                Confirm removal
              </button>
              <button className="quiet" disabled={busy} onClick={close}>
                Cancel
              </button>
            </>
          ) : edit !== undefined ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                void run(() => save(form));
              }}
            >
              <label>
                {edit === partner ? 'Partner name' : 'Branch name'}
                <input required name="name" defaultValue={edit?.name} maxLength={120} />
              </label>
              {edit !== partner && (
                <label>
                  Branch address
                  <input required name="address" defaultValue={edit?.address} minLength={3} maxLength={500} />
                </label>
              )}
              {edit === null && <BranchOptions />}
              <AdminContact entry={edit ?? undefined} branch={edit !== partner} />
              <button disabled={busy}>Save</button>
              <button className="quiet" type="button" disabled={busy} onClick={close}>
                Cancel
              </button>
            </form>
          ) : (
            selected && (
              <>
                <p>{selected.address}</p>
                <code>{selected.code}</code> · {selected.active ? 'Active' : 'Inactive'}
                {contact(selected)}
                {selected.active === 1 && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const result = await api(`/admin/partner-outlets/${selected.id}/publish`, {});
                        close();
                        await load();
                        changed();
                        notice(`Branch ${result.code} linked to ${result.campaigns} campaigns.`);
                      })
                    }
                  >
                    Include in all active and scheduled campaigns and valid vouchers
                  </button>
                )}
                <button disabled={busy} onClick={() => setEdit(selected)}>
                  Edit branch
                </button>
                <button disabled={busy} className="quiet" onClick={() => setConfirm(selected)}>
                  Remove branch
                </button>
              </>
            )
          )}
        </Modal>
      )}
    </div>
  );
}
