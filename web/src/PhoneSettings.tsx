import { useEffect, useState } from 'react';
import type { Api } from './AdminShared';
export function PhoneSettings({
  api,
  profile,
}: {
  api: Api;
  profile?: { name: string; email: string; invoicePhone?: string };
}) {
  const [contacts, setContacts] = useState<{ kind: string; value: string }[]>([]),
    [phone, setPhone] = useState(''),
    [challenge, setChallenge] = useState(''),
    [code, setCode] = useState(''),
    [error, setError] = useState(''),
    [status, setStatus] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    api('/contacts')
      .then(setContacts)
      .catch((e) => setError(e.message));
  }, []);
  async function submit() {
    if (busy) return;
    setBusy(true);
    setError('');
    setStatus('');
    try {
      if (!challenge) {
        const data = await api('/contacts/phone/request', { phone });
        setChallenge(data.challengeId);
        setStatus('Enter the verification code from your phone. Test codes are in the local inbox.');
      } else {
        await api('/contacts/phone/verify', { challengeId: challenge, code });
        setContacts(await api('/contacts'));
        setChallenge('');
        setPhone('');
        setCode('');
        setStatus('Phone verified. You can now sign in with this number.');
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="profileCard">
      {profile && (
        <>
          <h2>Your profile</h2>
          <dl>
            {Object.entries({
              Name: profile.name,
              Email: profile.email,
              Phone:
                contacts
                  .filter((c) => c.kind === 'phone')
                  .map((c) => c.value)
                  .join(', ') ||
                (profile.invoicePhone ? `${profile.invoicePhone} (unverified)` : 'No number added'),
            }).map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </>
      )}
      <details className="accountSettings">
        <summary>Phone sign-in settings</summary>
        <p>Verify a mobile number to use it for sign-in.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <label>
            Bangladesh mobile number
            <input
              type="tel"
              autoComplete="tel"
              required
              value={phone}
              disabled={!!challenge}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="01700000000"
            />
          </label>
          {challenge && (
            <label>
              Phone verification code
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                required
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
          )}
          <button disabled={busy}>{challenge ? 'Verify phone' : 'Send phone verification code'}</button>
          {challenge && (
            <button
              className="quiet"
              type="button"
              disabled={busy}
              onClick={() => {
                setChallenge('');
                setCode('');
              }}
            >
              Change number
            </button>
          )}
        </form>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <p role="status">{status}</p>
      </details>
    </div>
  );
}
