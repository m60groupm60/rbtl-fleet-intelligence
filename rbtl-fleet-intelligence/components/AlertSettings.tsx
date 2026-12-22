'use client';
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

const TYPES: { name: string; emoji: string }[] = [
  { name: 'Speeding Alert', emoji: '🚨' },
  { name: 'Traffic Light Violation', emoji: '🚦' },
  { name: 'Sign Violation', emoji: '🛑' },
  { name: 'Driver Distraction', emoji: '📱' },
  { name: 'Following Distance', emoji: '🚗🚙' },
];
const PLACEHOLDERS: [string, string][] = [
  ['{emoji}', 'Emoji for this alert'],
  ['{driver}', 'Tags the driver'],
  ['{vehicle}', 'Registration'],
  ['{alert}', 'Alert type'],
];

function Preview({ template, type, emoji }: { template: string; type: string; emoji: string }) {
  const lines = template.split('\\n').join('\n').split('\n');
  return (
    <div className="as-preview">
      {lines.map((line, li) => (
        <div key={li}>
          {line.split(/(\*\*[^*]+\*\*|\{emoji\}|\{driver\}|\{vehicle\}|\{alert\})/).map((p, i) =>
            p === '{driver}' ? <span key={i} className="as-tag">@Driver Name</span>
            : p === '{vehicle}' ? 'KW26ABC'
            : p === '{alert}' ? type
            : p === '{emoji}' ? emoji
            : p.startsWith('**') && p.endsWith('**') && p.length > 4 ? <b key={i}>{p.slice(2, -2)}</b>
            : p
          )}
        </div>
      ))}
    </div>
  );
}

const ROTA_FIELDS: { col: 'message_template' | 'reminder_template'; title: string; hint: string }[] = [
  { col: 'message_template', title: 'Request message', hint: 'Sent to each driver when you send the monthly availability request.' },
  { col: 'reminder_template', title: 'Reminder message', hint: 'Sent to drivers who have not submitted yet when you press "Remind non-responders".' },
];
const ROTA_PLACEHOLDERS: [string, string][] = [['{name}', "Driver's first name"], ['{month}', 'Month, e.g. January 2027'], ['{link}', "Driver's personal link (required)"]];

function RotaPreview({ template }: { template: string }) {
  const text = template.split('\\n').join('\n').replace(/\{name\}/g, 'Aadam').replace(/\{month\}/g, 'January 2027').replace(/\{link\}/g, 'https://rbtl-hub.co.uk/availability/…');
  return (
    <div className="as-preview">
      {text.split('\n').map((line, li) => (
        <div key={li}>{line.split(/(\*[^*]+\*)/).map((p, i) => p.length > 2 && p.startsWith('*') && p.endsWith('*') ? <b key={i}>{p.slice(1, -1)}</b> : p)}</div>
      ))}
    </div>
  );
}

function RotaMessages({ db, only, setError, setMessage }: { db: SupabaseClient; only: string; setError: (s: string) => void; setMessage: (s: string) => void }) {
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const { data, error: err } = await db.from('availability_settings').select('message_template,reminder_template').eq('id', 1).single();
      if (err) throw err;
      const m = { message_template: data.message_template as string, reminder_template: data.reminder_template as string };
      setSaved(m);
      setDraft(m);
    } catch (e) {
      setError(String((e as { message?: string })?.message || e));
    }
  }
  useEffect(() => { void load(); }, [db]);

  async function save(col: string, title: string) {
    if (busy) return;
    const text = draft[col] ?? '';
    setError(''); setMessage('');
    if (!text.trim()) { setError('The message cannot be empty.'); return; }
    if (!text.includes('{link}')) { setError('The message must include {link} so drivers get their personal link.'); return; }
    setBusy(true);
    try {
      const { data, error: err } = await db.from('availability_settings').update({ [col]: text, updated_at: new Date().toISOString() }).eq('id', 1).select('id');
      if (err) throw err;
      if (!data?.length) throw new Error('Nothing was saved.');
      setSaved(s => ({ ...s, [col]: text }));
      setMessage(title + ' saved. It is used the next time a request goes out.');
    } catch (e) {
      setError(String((e as { message?: string })?.message || e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {ROTA_FIELDS.filter(f => f.col === only).map(({ col, title, hint }) => {
        const text = draft[col] ?? '';
        const changed = text !== (saved[col] ?? '');
        return (
          <section className="panel" key={col}>
            <div className="panel-head"><h2>{title}</h2><span>{hint}</span></div>
            <div className="as-body">
              <div className="as-chips">
                {ROTA_PLACEHOLDERS.map(([ph, h]) => (
                  <button key={ph} type="button" title={h} onClick={() => setDraft(d => ({ ...d, [col]: (d[col] ?? '') + ph }))}>{ph}</button>
                ))}
              </div>
              <textarea value={text} aria-label={title} onChange={e => { const v = e.target.value; setDraft(d => ({ ...d, [col]: v })); setMessage(''); }} />
              <div><small>Preview (example data). Use *single asterisks* for bold.</small><RotaPreview template={text} /></div>
              <div className="as-chips">
                <button className="as-primary" disabled={busy || !changed} type="button" onClick={() => void save(col, title)}>Save</button>
                <button disabled={busy || !changed} type="button" onClick={() => setDraft(d => ({ ...d, [col]: saved[col] ?? '' }))}>Undo changes</button>
              </div>
            </div>
          </section>
        );
      })}
    </>
  );
}

export default function AlertSettings({ db, selected }: { db: SupabaseClient; selected: string }) {
  const [saved, setSaved] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function load() {
    setBusy(true);
    setError('');
    try {
      const { data, error: err } = await db.from('alert_message').select('alert_name,template');
      if (err) throw err;
      const m: Record<string, string> = {};
      for (const r of data || []) m[r.alert_name] = r.template;
      setSaved(m);
      setDraft(m);
    } catch (e) {
      setError(String((e as { message?: string })?.message || e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => { void load(); }, [db]);

  async function save(name: string) {
    if (busy) return;
    const text = draft[name] ?? '';
    setError('');
    setMessage('');
    if (!text.trim()) { setError('The message cannot be empty.'); return; }
    setBusy(true);
    try {
      const { data, error: err } = await db.from('alert_message').update({ template: text, updated_at: new Date().toISOString() }).eq('alert_name', name).select('alert_name');
      if (err) throw err;
      if (!data?.length) throw new Error('Nothing was saved. Run supabase/06_alert_message.sql in the Supabase SQL Editor first.');
      setSaved(s => ({ ...s, [name]: text }));
      setMessage(name + ' saved. New alerts will use it within about 5 minutes.');
    } catch (e) {
      setError(String((e as { message?: string })?.message || e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="as">
      <style>{`.as{min-width:0}.as .as-body{padding:20px;display:grid;gap:14px}.as textarea{box-sizing:border-box;width:100%;min-height:120px;padding:12px;border:1px solid #64748b;border-radius:9px;background:transparent;color:inherit;font:inherit;resize:vertical}.as .as-chips{display:flex;gap:8px;flex-wrap:wrap}.as button{cursor:pointer;border:1px solid #64748b;border-radius:7px;padding:8px 12px;background:transparent;color:inherit;font-size:13px}.as button:disabled{opacity:.5;cursor:not-allowed}.as .as-primary{background:#2563eb;border-color:#2563eb;color:#fff}.as .as-preview{padding:14px;border:1px dashed #64748b;border-radius:9px;background:#0b141f;color:#e2e8f0}.as .as-tag{color:#53bdeb;font-weight:700}.as .as-warn{color:#d97706}.as small{opacity:.75}`}</style>
      {error && <p className="error" role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {selected.startsWith('n:') && <section className="panel">
        <div className="panel-head"><h2>Netradyne alert message</h2><span>Sent to the WhatsApp group</span></div>
        <div className="as-body">
          <p>Each alert type has its own message in the WhatsApp group. Use **bold** for bold text and press Enter for a new line. Placeholders: {PLACEHOLDERS.map(([p]) => p).join(' ')}</p>
        </div>
      </section>}
      {!selected && <section className="panel"><div className="panel-head"><h2>Communication Alerts</h2></div><div className="as-body"><p>Choose a message from the menu on the left: Netradyne alerts, or the Rota request and reminder messages.</p></div></section>}
      {TYPES.filter(t => selected === 'n:' + t.name).map(({ name, emoji }) => {
        const text = draft[name] ?? '';
        const changed = text !== (saved[name] ?? '');
        return (
          <section className="panel" key={name}>
            <div className="panel-head"><h2>{emoji} {name}</h2></div>
            <div className="as-body">
              <div className="as-chips">
                {PLACEHOLDERS.map(([ph, hint]) => (
                  <button key={ph} type="button" title={hint} onClick={() => setDraft(d => ({ ...d, [name]: (d[name] ?? '') + ph }))}>{ph}</button>
                ))}
              </div>
              <textarea value={text} aria-label={name + ' message'} onChange={e => { const v = e.target.value; setDraft(d => ({ ...d, [name]: v })); setMessage(''); }} />
              {!text.includes('{driver}') && <small className="as-warn">No {'{driver}'} in this message, so the driver will not be tagged.</small>}
              <div><small>Preview (example data)</small><Preview template={text} type={name} emoji={emoji} /></div>
              <div className="as-chips">
                <button className="as-primary" disabled={busy || !changed} type="button" onClick={() => void save(name)}>Save</button>
                <button disabled={busy || !changed} type="button" onClick={() => setDraft(d => ({ ...d, [name]: saved[name] ?? '' }))}>Undo changes</button>
              </div>
            </div>
          </section>
        );
      })}
      {selected.startsWith('r:') && <RotaMessages db={db} only={selected.slice(2)} setError={setError} setMessage={setMessage} />}
    </section>
  );
}
