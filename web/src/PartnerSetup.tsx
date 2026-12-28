import { AdminContact, BranchOptions } from './PartnerProfile';
import { useEffect, useState } from 'react';
import { Modal } from './AdminTable';
import type { Api } from './AdminShared';

export function PartnerSetup({
  api,
  branch,
  defaultPartner,
  onCreated,
  close,
}: {
  api: Api;
  branch: boolean;
  defaultPartner: string;
  onCreated: (message: string, id?: string) => void;
  close: () => void;
}) {
  const [first, setFirst] = useState(false);
  const [partners, setPartners] = useState<{ id: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    if (branch)
      api('/admin/partner-options')
        .then(setPartners)
        .catch((e) => setError(e.message));
  }, [api, branch]);
  async function save(form: HTMLFormElement) {
    if (busy) return;
    const values = new FormData(form);
    const fields = Object.fromEntries(Array.from(values).filter(([key]) => !key.startsWith('first_')));
    const firstBranch = Object.fromEntries(
      Array.from(values)
        .filter(([key]) => key.startsWith('first_'))
        .map(([key, value]) => [key.slice(6), value]),
    );
    setBusy(true);
    setError('');
    try {
      const result = await api(branch ? '/admin/partner-outlets' : '/admin/partners', {
        ...fields,
        ...(first ? { branch: firstBranch } : {}),
      });
      onCreated(
        branch
          ? `Branch ${result.code} created. Linked to ${result.campaigns} campaigns.`
          : first
            ? 'Partner and first branch created.'
            : 'Partner created. Add a branch, then invite its team.',
        branch ? undefined : result.id,
      );
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <Modal title={branch ? 'Add branch' : 'Add partner'} busy={busy} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save(e.currentTarget);
        }}
      >
        {branch && (
          <label>
            Partner for new branch
            <select key={partners.length} name="partnerId" required defaultValue={defaultPartner}>
              <option value="">Choose a partner</option>
              {partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          {branch ? 'New branch name' : 'New partner name'}
          <input required name="name" maxLength={120} autoFocus />
        </label>
        {branch && (
          <label>
            New branch address
            <input required name="address" minLength={3} maxLength={500} />
          </label>
        )}
        {branch && <BranchOptions />}
        <AdminContact branch={branch} />
        {!branch && (
          <>
            <label className="check">
              <input type="checkbox" checked={first} onChange={(e) => setFirst(e.target.checked)} />
              Add first branch now
            </label>
            {first && (
              <fieldset>
                <legend>First branch</legend>
                <label>
                  Branch name
                  <input name="first_name" required maxLength={120} />
                </label>
                <label>
                  Branch address
                  <input required name="first_address" minLength={3} maxLength={500} />
                </label>
                <BranchOptions prefix="first_" />
                <AdminContact branch prefix="first_" />
              </fieldset>
            )}
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <button disabled={busy}>{branch ? 'Create branch' : 'Create partner'}</button>
      </form>
    </Modal>
  );
}
