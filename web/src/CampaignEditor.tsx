import { PhotoPicker } from './Brand';
import { useEffect, useState } from 'react';
import type { Api } from './AdminShared';
const dhaka = (time: Date) => new Date(time.getTime() + 21600000).toISOString().slice(0, 16);
const initial = () => ({
  name: '',
  description: '',
  minimum: '15',
  percent: '',
  offer: '',
  terms: '',
  amount: '500.00',
  validityDays: 30,
  state: 'draft',
  startsAt: dhaka(new Date()),
  endsAt: dhaka(new Date(Date.now() + 30 * 86400000)),
  automatic: false,
  outletIds: [] as string[],
  revision: undefined as number | undefined,
});
export function CampaignEditor({
  api,
  campaignId,
  onSaved,
}: {
  api: Api;
  campaignId: string | null;
  onSaved: (id: string) => void;
}) {
  const [image, setImage] = useState<File>();
  const [pickerKey, setPickerKey] = useState(0);
  const [uploadError, setUploadError] = useState('');
  const [form, setForm] = useState(initial),
    [outlets, setOutlets] = useState<import('./AdminShared').OutletSummary[]>([]),
    [error, setError] = useState(''),
    [status, setStatus] = useState(''),
    [busy, setBusy] = useState(false),
    [loading, setLoading] = useState(true);
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    (async () => {
      const branches = await api('/admin/partner-outlets');
      const campaign = campaignId ? await api(`/admin/campaigns/${campaignId}`) : null;
      if (!alive) return;
      setOutlets(branches);
      setForm(
        campaign
          ? {
              name: campaign.name,
              description: campaign.description,
              minimum: String(campaign.minimum_usd_cents / 100),
              percent: campaign.percent_bps ? String(campaign.percent_bps / 100) : '',
              offer: campaign.offer,
              terms: campaign.terms,
              amount: (Number(campaign.face_poisha) / 100).toFixed(2),
              validityDays: campaign.validity_days,
              state: campaign.state,
              startsAt: dhaka(new Date(campaign.starts_at)),
              endsAt: dhaka(new Date(campaign.ends_at)),
              automatic: campaign.auto_slot === 1,
              outletIds: campaign.outletIds,
              revision: campaign.revision,
            }
          : initial(),
      );
    })()
      .catch((e) => {
        if (alive) setError(e.message);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [campaignId]);
  async function upload(id: string, revision: number) {
    if (!image) return revision;
    const body = new FormData();
    body.set('banner', image);
    body.set('revision', String(revision));
    const result = await api(`/admin/campaigns/${id}/banner`, body);
    setImage(undefined);
    setPickerKey((k) => k + 1);
    return result.revision;
  }
  async function save() {
    setUploadError('');
    if (busy || loading) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      if (!/^[0-9]+(\.[0-9]{1,2})?$/.test(form.amount))
        throw new Error('Enter a fixed amount with at most two decimals.');
      const [whole, fraction = ''] = form.amount.split('.');
      const data = await api(campaignId ? `/admin/campaigns/${campaignId}` : '/admin/campaigns', {
        name: form.name,
        description: form.description,
        minimumUsdCents: Math.round(Number(form.minimum) * 100),
        percentBps: form.percent ? Math.round(Number(form.percent) * 100) : null,
        offer: form.offer,
        terms: form.terms,
        facePoisha: Number(whole) * 100 + Number(fraction.padEnd(2, '0')),
        validityDays: Number(form.validityDays),
        state: form.state,
        startsAt: new Date(`${form.startsAt}+06:00`).toISOString(),
        endsAt: new Date(`${form.endsAt}+06:00`).toISOString(),
        automatic: form.automatic,
        outletIds: form.outletIds,
        revision: form.revision,
      });
      let revision = data.revision;
      try {
        revision = await upload(data.id, data.revision);
        setStatus('Campaign saved. Previously issued vouchers retain their original terms and value.');
      } catch (err) {
        setUploadError(`Campaign saved, but the featured image failed to upload. ${(err as Error).message}`);
      }
      setForm((f) => ({ ...f, revision }));
      onSaved(data.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="campaignEditor">
      <h3>{campaignId ? 'Edit campaign' : 'Create campaign'}</h3>
      <p>
        Dates use Bangladesh time. Automatic vouchers require a signed payment above the USD amount below.
        Equal amounts do not qualify.
      </p>
      {!loading && (
        <div className="campaignActions">
          <PhotoPicker key={pickerKey} label="Featured image" disabled={busy} onPick={setImage} />
          {campaignId && (
            <button
              type="button"
              className="quiet"
              disabled={busy || !image || !form.revision}
              onClick={async () => {
                if (!form.revision) return;
                setBusy(true);
                setError('');
                setUploadError('');
                setStatus('');
                try {
                  const revision = await upload(campaignId, form.revision);
                  setForm((f) => ({ ...f, revision }));
                  setStatus('Featured image uploaded.');
                } catch (err) {
                  setUploadError((err as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Upload featured image
            </button>
          )}
          <button form="campaign-settings" type="submit" disabled={busy || !form.outletIds.length}>
            Save campaign
          </button>
        </div>
      )}
      {(error || uploadError) && (
        <p className="error" role="alert">
          {error || uploadError}
        </p>
      )}
      <p role="status">{status}</p>
      {loading ? (
        <p role="status">Loading campaign…</p>
      ) : (
        <form
          id="campaign-settings"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label>
            Campaign name
            <input
              required
              maxLength={120}
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
          </label>
          <label>
            Campaign description
            <textarea
              maxLength={1000}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </label>
          <label>
            Minimum payment in USD (must exceed)
            <input
              type="number"
              min={0}
              max={1000000}
              step="0.01"
              required
              value={form.minimum}
              onChange={(e) => setForm({ ...form, minimum: e.target.value })}
            />
          </label>
          <label>
            Percentage discount (optional)
            <input
              type="number"
              min="0.01"
              max={100}
              step="0.01"
              value={form.percent}
              onChange={(e) => setForm({ ...form, percent: e.target.value })}
            />
          </label>
          <p>
            Leave blank for a fixed discount. Percentage discounts round down to whole poisha and stop at the
            voucher value.
          </p>
          <label>
            Voucher offer
            <input
              required
              maxLength={255}
              value={form.offer}
              onChange={(e) => setForm({ ...form, offer: e.target.value })}
            />
          </label>
          <label>
            Terms
            <textarea
              required
              maxLength={10000}
              value={form.terms}
              onChange={(e) => setForm({ ...form, terms: e.target.value })}
            />
          </label>
          <label>
            Voucher value (BDT)
            <input
              inputMode="decimal"
              required
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
            />
          </label>
          <label>
            Validity from issuance (days)
            <input
              type="number"
              min={1}
              max={365}
              required
              value={form.validityDays}
              onChange={(e) => setForm({ ...form, validityDays: Number(e.target.value) })}
            />
          </label>
          <label>
            Issue window starts (Dhaka)
            <input
              type="datetime-local"
              required
              value={form.startsAt}
              onChange={(e) => setForm({ ...form, startsAt: e.target.value })}
            />
          </label>
          <label>
            Issue window ends (Dhaka)
            <input
              type="datetime-local"
              required
              value={form.endsAt}
              onChange={(e) => setForm({ ...form, endsAt: e.target.value })}
            />
          </label>
          <label>
            Campaign state
            <select value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })}>
              {['draft', 'scheduled', 'active', 'paused', 'ended'].map((state) => (
                <option key={state}>{state}</option>
              ))}
            </select>
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={form.automatic}
              onChange={(e) => setForm({ ...form, automatic: e.target.checked })}
            />
            <span>Use for automatic Upmind issuance</span>
          </label>
          <fieldset>
            <legend>Participating branches</legend>
            {outlets.map((o) => (
              <label className="check" key={o.id}>
                <input
                  type="checkbox"
                  disabled={!o.active}
                  checked={form.outletIds.includes(o.id)}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      outletIds: e.target.checked
                        ? [...form.outletIds, o.id]
                        : form.outletIds.filter((id) => id !== o.id),
                    })
                  }
                />
                <span>
                  {o.partner_name} · {o.name}
                  {!o.active ? ' (inactive)' : ''}
                </span>
              </label>
            ))}
          </fieldset>
        </form>
      )}
    </div>
  );
}
