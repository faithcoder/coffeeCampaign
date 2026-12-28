import { useState } from 'react';
import type { Api } from './AdminShared';
export function Adjustment({ api, id, refresh }: { api: Api; id: string; refresh: () => void }) {
  const [key] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  return (
    <details>
      <summary>Record adjustment</summary>
      <p>
        Record a correction for reconciliation. This leaves the original transfer intact and moves no funds.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const fields = new FormData(e.currentTarget);
          const delta =
            Math.round(Number(fields.get('amount')) * 100) * (fields.get('direction') === 'credit' ? 1 : -1);
          setBusy(true);
          setError('');
          try {
            await api(`/admin/redemptions/${id}/adjustments`, { key, delta, reason: fields.get('reason') });
            refresh();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Direction
          <select name="direction">
            <option value="credit">Increase partner balance</option>
            <option value="debit">Decrease partner balance</option>
          </select>
        </label>
        <label>
          Adjustment (BDT)
          <input name="amount" inputMode="decimal" pattern="[0-9]{1,7}([.][0-9]{1,2})?" required />
        </label>
        <label>
          Correction reason
          <input name="reason" minLength={3} maxLength={255} required />
        </label>
        <button disabled={busy}>Record adjustment</button>
        {error && <p role="alert">{error}</p>}
      </form>
    </details>
  );
}
