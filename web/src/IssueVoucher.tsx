import { useEffect, useState } from 'react';
import { Modal } from './AdminTable';
import { type Api, money } from './AdminShared';

type Customer = { id: string; name: string; phone?: string; email: string };
type Campaign = { id: string; name: string; face_poisha: number; validity_days: number };
export type Issued = {
  code: string;
  email: string;
  phone: string;
  invoice: string;
  expires: string;
  emailDelivery: string;
  delivery: string;
};

export function IssueVoucher({
  api,
  close,
  issued,
}: {
  api: Api;
  close: () => void;
  issued: (value: Issued) => void;
}) {
  const [options, setOptions] = useState<Campaign[]>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [repeat, setRepeat] = useState(false),
    [custom, setCustom] = useState(false);
  const [search, setSearch] = useState(''),
    [matches, setMatches] = useState<Customer[]>(),
    [customer, setCustomer] = useState<Customer>();
  const [check, setCheck] = useState<{ message: string; requestId?: string }>();
  useEffect(() => {
    api('/admin/issue-options')
      .then(setOptions)
      .catch((e) => setError(e.message));
  }, [api]);
  useEffect(() => {
    if (!repeat || customer || !search.trim()) return;
    let active = true;
    const delay = setTimeout(
      () =>
        api(`/admin/list/customers?page=1&q=${encodeURIComponent(search.trim())}`)
          .then((data) => {
            if (active) setMatches(data.items);
          })
          .catch((e) => {
            if (active) setError(e.message);
          }),
      220,
    );
    return () => {
      active = false;
      clearTimeout(delay);
    };
  }, [search, repeat, customer, api]);
  function reset() {
    setCheck(undefined);
    setError('');
  }
  return (
    <Modal title="Issue voucher" busy={busy} close={close}>
      <form
        className="issueForm"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy || check?.requestId || (repeat && !customer)) return;
          const form = new FormData(e.currentTarget);
          setBusy(true);
          setError('');
          try {
            const result = await api('/admin/vouchers/issue', {
              ...Object.fromEntries(form),
              customInvoice: custom,
              confirmed: form.has('confirmed'),
              sendSms: true,
            });
            issued({
              ...result,
              email: String(form.get('email')),
              phone: String(form.get('phone')),
              invoice: result.invoiceNumber,
            });
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <fieldset disabled={busy}>
          <legend>Recipient</legend>
          <div className="issueModes">
            {['Enter details', 'Issue another voucher'].map((text, i) => (
              <button
                type="button"
                key={text}
                aria-pressed={repeat === !!i}
                className={repeat === !!i ? '' : 'quiet'}
                onClick={() => {
                  setRepeat(!!i);
                  reset();
                }}
              >
                {text}
              </button>
            ))}
          </div>
          {repeat && !customer ? (
            <div>
              <label>
                Find a customer
                <input
                  type="search"
                  maxLength={150}
                  placeholder="Name, email or phone"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setMatches(undefined);
                    reset();
                  }}
                />
              </label>
              {matches?.map((c) => (
                <button
                  className="quiet customerChoice"
                  type="button"
                  key={c.id}
                  onClick={() => {
                    setCustomer(c);
                    reset();
                  }}
                >
                  <strong>{c.name}</strong>
                  <span>{c.email}</span>
                </button>
              ))}
              {matches?.length === 0 && <p role="status">No matching customers.</p>}
            </div>
          ) : (
            <div key={repeat ? customer?.id : 'new'}>
              {repeat && (
                <button
                  type="button"
                  className="quiet"
                  onClick={() => {
                    setCustomer(undefined);
                    reset();
                  }}
                >
                  Change customer
                </button>
              )}
              <label>
                Email
                <input
                  type="email"
                  defaultValue={repeat ? customer?.email : ''}
                  readOnly={repeat}
                  onChange={reset}
                  name="email"
                  maxLength={254}
                  required
                />
              </label>
              <div className="coordinateFields">
                <label>
                  Customer name (optional)
                  <input
                    defaultValue={repeat ? customer?.name : ''}
                    readOnly={repeat}
                    name="name"
                    maxLength={120}
                  />
                </label>
                <label>
                  Mobile number
                  <input
                    name="phone"
                    type="tel"
                    defaultValue={repeat ? customer?.phone : ''}
                    required
                    placeholder="01712345678"
                    maxLength={30}
                  />
                </label>
              </div>
            </div>
          )}
        </fieldset>
        {(!repeat || customer) && (
          <fieldset disabled={busy}>
            <legend>Invoice and campaign</legend>
            <label className="check">
              <input
                type="checkbox"
                checked={custom}
                onChange={(e) => {
                  setCustom(e.target.checked);
                  reset();
                }}
              />
              Use a custom invoice
            </label>
            <label>
              {custom ? 'Custom invoice number' : 'Invoice number'}
              <input
                key={String(custom)}
                name="invoiceNumber"
                onChange={reset}
                minLength={3}
                maxLength={custom ? 57 : 64}
                required
                placeholder={custom ? 'EX-2026-001' : 'A-INV-123456'}
              />
            </label>
            {custom ? (
              <>
                <small>The invoice will have a SPECIAL: prefix and bypass Upmind payment verification.</small>
                <label>
                  Internal reason
                  <input
                    name="exceptionReason"
                    required
                    minLength={3}
                    maxLength={255}
                    placeholder="Customer goodwill adjustment"
                  />
                </label>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="quiet"
                  onClick={async (e) => {
                    const fields = new FormData(e.currentTarget.form!);
                    setBusy(true);
                    reset();
                    try {
                      setCheck(
                        await api('/admin/vouchers/check-invoice', {
                          email: fields.get('email'),
                          invoiceNumber: fields.get('invoiceNumber'),
                        }),
                      );
                    } catch (e) {
                      setError((e as Error).message);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Check invoice
                </button>
                {check && (
                  <p role="status">
                    {check.message}{' '}
                    {check.requestId && <a href={`#requests/${check.requestId}`}>Review request</a>}
                  </p>
                )}
              </>
            )}
            {!check?.requestId && (
              <>
                <label>
                  Campaign
                  <select required name="campaignId">
                    <option value="">Choose an active campaign</option>
                    {options?.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name} · {money(o.face_poisha)} · {o.validity_days} days
                      </option>
                    ))}
                  </select>
                </label>
                {options?.length === 0 && (
                  <p role="alert">Activate a campaign with a participating branch first.</p>
                )}
                <label className="check">
                  <input key={String(custom)} type="checkbox" required name="confirmed" />
                  <span>
                    {custom
                      ? 'I approve this exception and have checked the recipient details.'
                      : 'I verified the paid invoice, eligibility and recipient details.'}
                  </span>
                </label>
                <p>
                  The customer will receive the voucher code and sign-in link by email and SMS according to
                  delivery settings.
                </p>
              </>
            )}
          </fieldset>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {(!repeat || customer) && !check?.requestId && (
          <button disabled={busy || !options?.length}>Issue voucher and notify customer</button>
        )}
      </form>
    </Modal>
  );
}
