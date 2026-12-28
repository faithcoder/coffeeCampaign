import { useEffect, useState } from 'react';
import { TemplateLibrary } from './TemplateLibrary';
import type { Api } from './AdminShared';
type Config = {
  channel: 'email' | 'sms';
  revision: number;
  configured: boolean;
  sender: string;
  senderName?: string;
  host?: string;
  port?: number;
  tls?: string;
  username?: string;
  endpoint?: string;
  provider?: string;
};
const defaults: Config[] = [
  {
    channel: 'email',
    revision: 0,
    configured: false,
    sender: '',
    host: '',
    port: 587,
    tls: 'STARTTLS',
    username: '',
  },
  {
    channel: 'sms',
    revision: 0,
    configured: false,
    sender: 'Hosting.com',
    provider: 'BulkSMSBD',
    endpoint: 'https://bulksmsbd.net/api/smsapi',
  },
];

type Access = {
  hosted?: boolean;
  superUser?: boolean;
  mode: 'test' | 'live';
  revision: number;
  broad?: Record<'email' | 'sms', boolean>;
  manage: boolean;
  staff: boolean;
  email: boolean;
  sms: boolean;
  keyReady: boolean;
};
function Channel({
  config,
  api,
  access,
  onSaved,
}: {
  config: Config;
  api: Api;
  access: Access;
  onSaved: (next: Config) => void;
}) {
  const [saved, setSaved] = useState(config),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  const email = saved.channel === 'email';
  const [dirty, setDirty] = useState(false);
  const [recipient, setRecipient] = useState('');
  async function remote(send: boolean) {
    if (
      send &&
      !window.confirm(
        `Send a real ${email ? 'email' : 'SMS'} to ${recipient.trim()}?${email ? '' : ' SMS charges may apply.'}`,
      )
    )
      return;
    setBusy(true);
    setMessage('');
    try {
      const r = await api('/admin/delivery-settings/provider', {
        channel: saved.channel,
        ...(send ? { to: recipient } : {}),
      });
      setMessage(r.message);
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function sample() {
    setBusy(true);
    setMessage('');
    try {
      await api('/admin/delivery-settings/sample', {
        channel: saved.channel,
        revision: saved.revision,
        sampleId: crypto.randomUUID(),
      });
      setMessage(`Sample ${email ? 'email' : 'SMS'} queued for the Test Inbox. No provider contacted.`);
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function check() {
    setBusy(true);
    setMessage('');
    try {
      const result = await api('/admin/delivery-settings/check', {
        channel: saved.channel,
        revision: saved.revision,
      });
      setMessage(
        `Saved ${email ? 'email' : 'SMS'} credential opened. Sample sign-in message prepared locally (${result.length} characters). No provider contacted.`,
      );
    } catch (error) {
      setMessage((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="history providerCard">
      <h3>{email ? 'SMTP email' : 'SMS gateway'}</h3>
      {!access[saved.channel] ? (
        <p>Local inbox only</p>
      ) : !saved.configured ? (
        <p>Local inbox only · Save credentials before enabling this channel.</p>
      ) : access.mode === 'test' ? (
        <p>
          Test inbox · {email ? 'SMTP authentication' : 'Balance check'} available now. Switch to Live to
          send.
        </p>
      ) : access.broad?.[saved.channel] ? (
        <p role="alert">
          <strong>
            {email
              ? 'Real email delivery to all valid addresses except .test'
              : 'Real SMS delivery to all Bangladesh mobile numbers (013–019). Charges may apply.'}
          </strong>
        </p>
      ) : (
        <p>{access[saved.channel] ? 'Allowlisted recipients only' : 'Local inbox only'}</p>
      )}
      {access.mode === 'live' ? (
        saved.configured && (
          <dl className="providerIdentity">
            <dt>{email ? 'SMTP host' : 'Provider'}</dt>
            <dd>{email ? saved.host : saved.provider}</dd>
            <dt>{email ? 'From' : 'Sender ID'}</dt>
            <dd>{saved.sender}</dd>
          </dl>
        )
      ) : (
        <form
          inert={busy || !access.manage}
          onChange={() => {
            setDirty(true);
            setMessage('');
          }}
          autoComplete="off"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = e.currentTarget,
              fields = new FormData(form);
            const data = {
              channel: saved.channel,
              revision: saved.revision,
              secret: fields.get('secret'),
              sender: fields.get('sender'),
              ...(email
                ? {
                    senderName: fields.get('senderName'),
                    host: fields.get('host'),
                    port: Number(fields.get('port')),
                    tls: fields.get('tls'),
                    username: fields.get('username'),
                  }
                : { provider: fields.get('provider'), endpoint: fields.get('endpoint') }),
            };
            setBusy(true);
            setMessage('');
            try {
              const next = await api('/admin/delivery-settings', data);
              setSaved(next);
              onSaved(next);
              (form.elements.namedItem('secret') as HTMLInputElement).value = '';
              setDirty(false);
              setMessage('Settings saved.');
            } catch (error) {
              setMessage((error as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {email ? (
            <>
              <label>
                SMTP host
                <input name="host" required defaultValue={saved.host} placeholder="mail.example.test" />
              </label>
              <div className="coordinateFields">
                <label>
                  Port
                  <input name="port" type="number" required min="1" max="65535" defaultValue={saved.port} />
                </label>
                <label>
                  Encryption
                  <select name="tls" defaultValue={saved.tls}>
                    <option>STARTTLS</option>
                    <option>TLS</option>
                  </select>
                </label>
              </div>
              <label>
                Sender name
                <input name="senderName" defaultValue={saved.senderName ?? 'Hosting.com'} maxLength={100} />
              </label>
              <label>
                Mailbox username
                <input name="username" required defaultValue={saved.username} />
              </label>
            </>
          ) : (
            <>
              <label>
                SMS provider
                <input name="provider" required defaultValue={saved.provider} />
              </label>
              <label>
                Gateway endpoint (optional)
                <input
                  type="url"
                  name="endpoint"
                  placeholder="https://gateway.example.test/messages"
                  defaultValue={saved.endpoint}
                />
              </label>
              <small>Use the HTTPS endpoint above. Enter the API key separately.</small>
            </>
          )}
          <label>
            {email ? 'Sender email' : 'Sender ID'}
            <input type={email ? 'email' : 'text'} name="sender" required defaultValue={saved.sender} />
          </label>
          <label>
            {email ? 'SMTP password' : 'SMS API key'}
            <input
              name="secret"
              type="password"
              autoComplete="new-password"
              required={!saved.configured}
              placeholder={saved.configured ? 'Saved · leave blank to keep' : 'Enter credential'}
            />
          </label>
          <button className="providerSave" disabled={busy || !access.manage}>
            Save {email ? 'email' : 'SMS'} settings
          </button>
        </form>
      )}
      {dirty && <small>Save changes before testing.</small>}
      {access.hosted && access.superUser && !access[saved.channel] && (
        <p>External delivery is disabled for this channel in Enhance.</p>
      )}
      {saved.configured && access.manage && (
        <div className="providerTools">
          {access.staff && access[saved.channel] && (
            <div className="providerCheck">
              <div>
                <h4>{email ? 'Mail server' : 'Gateway balance'}</h4>
                <small>{email ? 'Verify the saved connection.' : 'Check your BulkSMSBD credit.'}</small>
              </div>
              <button disabled={busy || dirty} className="quiet" onClick={() => remote(false)}>
                {email ? 'Test SMTP connection' : 'Check SMS balance'}
              </button>
            </div>
          )}
          {access.staff && access[saved.channel] && access.mode === 'live' && (
            <div className="providerTest">
              <label>
                Test {email ? 'email' : 'mobile number'}
                <input
                  placeholder={email ? 'name@example.com' : '017XXXXXXXX'}
                  autoComplete="off"
                  value={recipient}
                  type={email ? 'email' : 'tel'}
                  onChange={(e) => setRecipient(e.target.value)}
                />
              </label>
              <button disabled={busy || dirty || !recipient.trim()} onClick={() => remote(true)}>
                Send test {email ? 'email' : 'SMS'}
              </button>
            </div>
          )}
          <details className="providerLocal">
            <summary>Local {email ? 'email' : 'SMS'} checks</summary>
            <small>Preview a sample without contacting the provider.</small>
            <div className="toolButtons">
              <button type="button" className="quiet" disabled={busy || dirty} onClick={check}>
                Check saved {email ? 'email' : 'SMS'} locally
              </button>
              <button type="button" className="quiet" disabled={busy || dirty} onClick={sample}>
                Queue sample {email ? 'email' : 'SMS'} locally
              </button>
            </div>
          </details>
        </div>
      )}
      <p role="status">{message}</p>
    </article>
  );
}

export function DeliverySettings({ api }: { api: Api }) {
  const [items, setItems] = useState<Config[]>(),
    [error, setError] = useState('');
  const [access, setAccess] = useState<Access>();
  const [saving, setSaving] = useState(false);
  const [view, choose] = useState<'providers' | 'email' | 'sms'>('providers');
  async function switchMode(mode: Access['mode']) {
    if (!access || saving || mode === access.mode) return;
    const scope = (channel: 'email' | 'sms') =>
      !access[channel] || !items?.some((i) => i.channel === channel && i.configured)
        ? 'local only'
        : access.broad?.[channel]
          ? 'all eligible recipients'
          : 'approved recipients only';
    if (
      mode === 'live' &&
      !window.confirm(
        `Enable real delivery? Email — ${scope('email')}. SMS — ${scope('sms')}. New messages and reminders may incur charges.`,
      )
    )
      return;
    setSaving(true);
    setError('');
    try {
      const providers = Object.fromEntries(
        (items ?? []).filter((i) => access[i.channel] && i.configured).map((i) => [i.channel, i.revision]),
      );
      const state = await api('/admin/delivery-settings/mode', {
        mode,
        revision: access.revision,
        ...(mode === 'live' ? { providers } : {}),
      });
      setAccess({ ...access, ...state });
      window.dispatchEvent(new Event('delivery-change'));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  useEffect(() => {
    Promise.all([api('/admin/delivery-settings'), api('/admin/delivery-settings/access')])
      .then(([items, access]) => {
        setItems(items);
        setAccess(access);
      })
      .catch((e) => setError(e.message));
  }, [api]);
  return (
    <>
      <div className="messageTabs" role="group" aria-label="Message settings">
        {(['providers', 'email', 'sms'] as const).map((k) => (
          <button className="quiet" key={k} aria-pressed={view === k} onClick={() => choose(k)}>
            {k === 'providers' ? 'Delivery settings' : k === 'email' ? 'Email templates' : 'SMS templates'}
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      {view !== 'providers' ? (
        <TemplateLibrary key={view} api={api} channel={view} editable={!!access?.manage} />
      ) : (
        <>
          {access && (
            <div className="modeBar" data-mode={access.mode}>
              <div>
                <h3>Delivery mode</h3>
                <p role="status">
                  {access.mode === 'live'
                    ? 'Live · Configured channels send new messages to approved recipients. SMS charges may apply.'
                    : 'Test · Messages stay local. Live applies only to new messages from configured channels.'}
                </p>
              </div>
              <div role="group" aria-label="Delivery mode">
                {(['test', 'live'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={access.mode === m}
                    disabled={
                      !items ||
                      !access.staff ||
                      !access.manage ||
                      saving ||
                      (m === 'live' && !access.email && !access.sms)
                    }
                    onClick={() => switchMode(m)}
                  >
                    {m === 'test' ? 'Test' : 'Live'}
                  </button>
                ))}
              </div>
            </div>
          )}
          {access?.mode === 'live' && <p>Switch to Test before adding or changing a provider.</p>}
          {access?.hosted && !access.manage && (
            <p role="status">Sign in as Super Admin to manage external delivery.</p>
          )}
          {access && !access.hosted && !access.staff && (
            <p role="status">
              {access.manage ? 'Local previews available.' : 'Settings are read-only.'} For provider access,
              sign out and sign in with an administrator password.
            </p>
          )}
          {access && !access.keyReady && (
            <p className="error" role="alert">
              Check TEST_ENCRYPTION_KEY in Enhance. Restore the original 64-character hexadecimal key.
            </p>
          )}
          {items &&
            access &&
            defaults.map((d) => (
              <Channel
                onSaved={(next) =>
                  setItems((prev) => [...(prev ?? []).filter((i) => i.channel !== next.channel), next])
                }
                access={access}
                key={d.channel + access.mode}
                config={items.find((i) => i.channel === d.channel) ?? d}
                api={api}
              />
            ))}
        </>
      )}
    </>
  );
}
