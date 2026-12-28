import { useEffect, useRef, useState } from 'react';
import { Plus, Mail, MessageSquare } from 'lucide-react';
import type { Api } from './AdminShared';
type Template = {
  name: string;
  label: string;
  event?: string;
  variant?: string;
  channel: string;
  subject?: string;
  defaultSubject?: string;
  body: string;
  original: string;
  required: string[];
  preview: string;
  revision: number;
  locked?: boolean;
};
export function TemplateLibrary({
  api,
  channel,
  editable,
}: {
  api: Api;
  channel: 'email' | 'sms';
  editable: boolean;
}) {
  const [items, setItems] = useState<Template[]>([]),
    [selected, select] = useState('');
  const [adding, add] = useState(false),
    [error, fail] = useState(''),
    [notice, note] = useState('');
  const email = channel === 'email';
  useEffect(() => {
    api('/admin/templates')
      .then((all: Template[]) => setItems(all.filter((t) => t.channel === channel)))
      .catch((e) => fail(e.message));
  }, [api, channel]);
  if (error) return <p role="alert">{error}</p>;
  if (!items.length) return <p>Loading templates…</p>;
  const events = items.filter((t) => !t.variant);
  const item = items.find((t) => t.name === selected) ?? events[0];
  const current = events.find((t) => t.name === item.event) ?? item;
  const copies = items.filter((t) => t.variant && t.event === current.name);
  function change(name: string) {
    select(name);
    note('');
    add(false);
  }
  function saved(next: Template) {
    setItems((list) =>
      [...list.filter((t) => t.name !== next.name), next].sort((a, b) => a.label.localeCompare(b.label)),
    );
    change(next.name);
    note(
      next.variant
        ? 'Template saved. Select “Use for future messages” to activate it.'
        : 'Active template updated. Queued messages keep their original text.',
    );
  }
  return (
    <div className="templateLibrary">
      <div className="directoryTop">
        <div>
          <h2>{email ? 'Email' : 'SMS'} templates</h2>
          <p>Choose a message, then edit its active text or save another version.</p>
        </div>
        {editable && item.event && !item.locked && !adding && (
          <button
            onClick={() => {
              note('');
              add(true);
            }}
          >
            <Plus />
            Add template
          </button>
        )}
      </div>
      <div className="templateSelectors">
        <label>
          Message template
          <select value={current.name} onChange={(e) => change(e.target.value)}>
            {events.map((t) => (
              <option key={t.name} value={t.name}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        {!!item.event && (
          <label>
            Saved version
            <select value={item.name} onChange={(e) => change(e.target.value)}>
              <option value={current.name}>Active template</option>
              {copies.map((t) => (
                <option key={t.name} value={t.name}>
                  {t.variant}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {notice && <p role="status">{notice}</p>}
      <Editor
        key={`${item.name}:${item.revision}:${adding}`}
        {...{ item, current, adding, api, saved, editable }}
        cancel={() => add(false)}
      />
    </div>
  );
}

function Editor({
  item,
  current,
  adding,
  api,
  saved,
  editable,
  cancel,
}: {
  item: Template;
  current: Template;
  adding: boolean;
  api: Api;
  saved: (t: Template) => void;
  editable: boolean;
  cancel: () => void;
}) {
  const [title, setTitle] = useState(''),
    [body, setBody] = useState(item.body),
    [subject, setSubject] = useState(item.subject ?? '');
  const [preview, show] = useState(item.preview),
    [error, fail] = useState(''),
    [busy, wait] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const email = item.channel === 'email',
    locked = item.locked ?? ['sms_login', 'verify_phone', 'verify_shop_phone'].includes(item.name);
  const tokens = [...item.required, ...(item.event === 'shop_verification' ? ['{posCode}'] : [])];
  function change(v: string) {
    setBody(v);
    show('');
    fail('');
  }
  function insert(v: string) {
    const el = ref.current;
    if (!el) return;
    const pos = el.selectionStart;
    const next = body.slice(0, pos) + v + body.slice(el.selectionEnd);
    if (next.length > 1000) return;
    change(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(pos + v.length, pos + v.length);
    });
  }
  async function submit(action: 'preview' | 'save' | 'activate') {
    if (busy) return;
    if (
      action === 'activate' &&
      !confirm(`Replace the active ${current.label} template for future messages?`)
    )
      return;
    const target = action === 'activate' ? current : item;
    const name = adding && action === 'save' ? `${current.name}:${title.trim()}` : target.name;
    wait(true);
    fail('');
    try {
      const data = await api(
        `/admin/templates/${encodeURIComponent(name)}${action === 'preview' ? '/preview' : ''}`,
        action === 'preview'
          ? { body }
          : { body, revision: adding ? 0 : target.revision, ...(email && item.event ? { subject } : {}) },
      );
      show(data.preview);
      if (action !== 'preview')
        saved({ ...target, ...data, name, subject, variant: adding ? title.trim() : target.variant });
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  const invalid =
    busy || !preview || !editable || (email && !!item.event && !subject.trim()) || (adding && !title.trim());
  return (
    <div className="templateEdit">
      <div>
        {adding && (
          <label>
            Template name
            <input
              maxLength={24}
              value={title}
              placeholder="e.g. Weekend offer"
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
        )}
        {email && item.event && (
          <label>
            Subject
            <input
              maxLength={150}
              disabled={!editable || busy}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
            />
          </label>
        )}
        {locked ? (
          <p>BulkSMSBD requires this exact OTP format. The verification code is inserted automatically.</p>
        ) : (
          <>
            <label>
              Message text
              <textarea
                ref={ref}
                rows={email ? 9 : 5}
                value={body}
                maxLength={1000}
                disabled={busy || !editable}
                onChange={(e) => change(e.target.value)}
              />
            </label>
            <small>{body.length}/1000 characters · Insert each required variable once.</small>
            <div className="tokenButtons">
              {tokens.map((token) => (
                <button
                  key={token}
                  disabled={!editable || busy}
                  type="button"
                  className="quiet"
                  onClick={() => insert(token)}
                >
                  {token}
                </button>
              ))}
            </div>
            {item.event === 'shop_verification' && <small>The POS code is appended if omitted.</small>}
            <div className="toolButtons">
              <button className="quiet" disabled={busy || !body.trim()} onClick={() => submit('preview')}>
                Preview with sample data
              </button>
              <button
                disabled={invalid || (!adding && body === item.body && subject === (item.subject ?? ''))}
                onClick={() => submit('save')}
              >
                Save template
              </button>
              {item.variant && !adding && (
                <button
                  disabled={invalid || item.body !== body || item.subject !== subject}
                  onClick={() => submit('activate')}
                >
                  Use for future messages
                </button>
              )}
              {adding ? (
                <button className="quiet" onClick={cancel}>
                  Cancel
                </button>
              ) : (
                <button
                  className="quiet"
                  disabled={!editable || busy}
                  onClick={() => {
                    change(item.original);
                    setSubject(item.defaultSubject ?? '');
                  }}
                >
                  Use default text
                </button>
              )}
            </div>
          </>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
      </div>
      <div className="messagePreview">
        <h3>
          {email ? <Mail /> : <MessageSquare />}
          {email ? 'Email' : 'SMS'} preview
        </h3>
        {email && subject && <strong>{subject}</strong>}
        <p>{preview || 'Preview the updated message to check its variables before saving.'}</p>
      </div>
    </div>
  );
}
