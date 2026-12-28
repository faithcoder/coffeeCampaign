import { useEffect, useState } from 'react';
import { Plus, Search } from 'lucide-react';
import { AdminTable, Modal, Pager } from './AdminTable';
import { OutletEditor } from './OutletManagement';
import type { Api } from './AdminShared';

export function PartnerBranches({ api, revision, add }: { api: Api; revision: number; add: () => void }) {
  const [publishing, setPublishing] = useState(false),
    [notice, setNotice] = useState('');
  const [branches, setBranches] = useState<import('./AdminShared').BranchRecord[]>([]),
    [selected, select] = useState('');
  const [page, setPage] = useState(1);
  const [q, search] = useState(''),
    [loading, wait] = useState(true),
    [error, fail] = useState('');
  async function refresh() {
    setBranches(await api('/managed-outlets'));
  }
  useEffect(() => {
    wait(true);
    fail('');
    refresh()
      .catch((e) => fail(e.message))
      .finally(() => wait(false));
  }, [api, revision]);
  const branch = branches.find((b) => b.id === selected);
  const matches = branches.filter((b) =>
    [b.name, b.partner_name, b.address, b.code].join(' ').toLowerCase().includes(q.trim().toLowerCase()),
  );
  const current = Math.min(page, Math.max(1, Math.ceil(matches.length / 10)));
  return (
    <div className="panel">
      <div className="tableTools">
        <div className="search">
          <Search />
          <input
            type="search"
            aria-label="Search branches"
            placeholder="Search partner, branch or address"
            value={q}
            onChange={(e) => {
              search(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <button onClick={add}>
          <Plus />
          Add branch
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <AdminTable
        title="Branches"
        columns={['Branch', 'Partner', 'Branch code', 'Status'].map((label) => ({ label }))}
        rows={matches.slice((current - 1) * 10, current * 10)}
        loading={loading}
        select={(b) => {
          setNotice('');
          select(b.id);
        }}
        cells={(b) => [
          <>
            {b.name}
            <small>{b.address}</small>
          </>,
          b.partner_name,
          b.code,
          b.active ? 'Active' : 'Inactive',
        ]}
      />
      <Pager page={current} size={10} total={matches.length} onPage={setPage} />
      {branch && (
        <Modal title={branch.name} close={() => select('')} wide>
          <p>
            {branch.partner_name} · {branch.code}
          </p>{' '}
          {!!branch.active && (
            <>
              <button
                disabled={publishing}
                onClick={async () => {
                  setPublishing(true);
                  setNotice('');
                  try {
                    const result = await api(`/admin/partner-outlets/${branch.id}/publish`, {});
                    await refresh();
                    search('');
                    setNotice(
                      `Branch ${result.code} linked to ${result.campaigns} campaigns. Existing QR links remain valid.`,
                    );
                  } catch (e) {
                    setNotice((e as Error).message);
                  } finally {
                    setPublishing(false);
                  }
                }}
              >
                Include in all active and scheduled campaigns and valid vouchers
              </button>
              <p role="status">{notice}</p>
            </>
          )}
          <OutletEditor
            admin
            key={`${branch.id}:${branch.revision}`}
            api={api}
            outlet={branch}
            refresh={refresh}
          />
        </Modal>
      )}
    </div>
  );
}
