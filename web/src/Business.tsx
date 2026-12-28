import { useState } from 'react';
import type { Api } from './AdminShared';
export function Business({
  api,
  partner,
  refresh,
}: {
  api: Api;
  partner: { partner_id: string; partner_name: string };
  refresh: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [result, setResult] = useState('');
  async function save(form: HTMLFormElement, action: 'rename' | 'branch') {
    const data = new FormData(form);
    setBusy(true);
    setError('');
    setResult('');
    try {
      await api(`/business/${partner.partner_id}`, {
        action,
        name: data.get('name'),
        ...(action === 'branch' ? { address: data.get('address') } : { previous: partner.partner_name }),
      });
      if (action === 'branch') form.reset();
      await refresh();
      setResult(
        action === 'branch'
          ? 'Branch added. Select it below to configure contact, PIN and activation.'
          : 'Business name saved.',
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <details>
      <summary>Manage {partner.partner_name}</summary>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save(e.currentTarget, 'rename');
        }}
      >
        <label>
          Business name
          <input name="name" required maxLength={120} defaultValue={partner.partner_name} />
        </label>
        <button disabled={busy}>Save business name</button>
      </form>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save(e.currentTarget, 'branch');
        }}
      >
        <label>
          New branch name
          <input name="name" required maxLength={120} />
        </label>
        <label>
          New branch address
          <input name="address" required minLength={3} maxLength={500} />
        </label>
        <button disabled={busy}>Add inactive branch</button>
      </form>
      {error && <p role="alert">{error}</p>}
      <p role="status">{result}</p>
    </details>
  );
}
