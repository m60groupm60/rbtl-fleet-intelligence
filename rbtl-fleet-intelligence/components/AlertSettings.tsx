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

const ukTime = (iso: string | null | undefined) => iso ? new Date(iso).toLocaleString('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : 'never';

function NetradyneSwitch({ db, setError, setMessage }: { db: SupabaseClient; setError: (s: string) => void; setMessage: (s: string) => void }) {
  const [st, setSt] = useState<{ enabled: boolean; baseline_pending: boolean; last_sent_at: string | null } | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const { data, error: err } = await db.from('netradyne_alert_settings').select('enabled,baseline_pending,last_sent_at').eq('id', 1).single();
      if (err) throw err;
      setSt(data as typeof st);
    } catch (e) {
      setError(String((e as { message?: string })?.message || e) + ' (run supabase/09_comm_switches.sql in the Supabase SQL Editor first)');
    }
  }
  useEffect(() => { void load(); const t = setInterval(() => void load(), 15000); return () => clearInterval(t); }, [db]);

  async function toggle(next: boolean) {
    if (busy || !st) return;
    const ok = next
      ? window.confirm('Turn Netradyne alerts ON?\n\nAlerts that are already waiting right now will be skipped. From then on, each new alert is posted to the WhatsApp group within about 5 minutes.')
      : window.confirm('Turn Netradyne alerts OFF?\n\nNothing will be posted until you switch them back on. Alerts that happen while it is off are skipped.');
    if (!ok) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const { error: err } = await db.from('netradyne_alert_settings').update({ enabled: next, baseline_pending: next, updated_at: new Date().toISOString() }).eq('id', 1);
      if (err) throw err;
      setSt({ ...st, enabled: next, baseline_pending: next });
      setMessage(next ? 'Netradyne alerts are ON.' : 'Netradyne alerts are OFF.');
    } catch (e) {
      setError(String((e as { message?: string })?.message || e));
    } finally {
      setBusy(false);
    }
  }

  if (!st) return null;
  return (
    <section className="panel">
      <div className="panel-head"><h2>🚨 Netradyne alerts to WhatsApp</h2><span>{st.enabled ? 'ON' : 'OFF'}</span></div>
      <div className="as-body">
        <p>{st.enabled ? 'New Netradyne alerts are posted to the WhatsApp group within about 5 minutes.' : 'Nothing is being posted to the WhatsApp group.'}</p>
        {st.enabled && st.baseline_pending && <small>Starting up: alerts already waiting are being skipped, then new ones will be posted.</small>}
        <div className="as-chips">
          <button className="as-primary" type="button" disabled={busy} onClick={() => void toggle(!st.enabled)}>{st.enabled ? 'Turn OFF' : 'Turn ON'}</button>
        </div>
        <small>Last alert posted: {ukTime(st.last_sent_at)}</small>
      </div>
    </section>
  );
}

type CQ = { enabled: boolean; send_time: string; message_template: string; line_template: string; all_done_template: string };
const CQ_FIELDS: { col: 'message_template' | 'line_template' | 'all_done_template'; title: string; hint: string; chips: [string, string][] }[] = [
  { col: 'message_template', title: 'Message with vans outstanding', hint: 'Sent when some vans have not completed their Daily Check.', chips: [['{date}', 'Date'], ['{done}', 'Vans checked'], ['{total}', 'Vans assigned'], ['{outstanding}', 'Vans not checked'], ['{list}', 'The list of unchecked vans']] },
  { col: 'line_template', title: 'Line for each unchecked van', hint: 'One line per van, filled into {list}. The driver is tagged.', chips: [['{vehicle}', 'Registration'], ['{driver}', 'Tags the driver']] },
  { col: 'all_done_template', title: 'Message when every van is checked', hint: 'Sent instead when nothing is outstanding.', chips: [['{date}', 'Date'], ['{total}', 'Vans assigned']] },
];
const cqPreview = (t: string, kind: string, c: CQ) => {
  const line = c.line_template.split('{vehicle}').join('KW26ABC').split('{driver}').join('@Driver Name');
  const list = [line, line.split('KW26ABC').join('KN76VDM')].join('\n');
  return t.split('\\n').join('\n').split('{date}').join('22/12/2026').split('{done}').join('16').split('{total}').join('18').split('{outstanding}').join('2').split('{list}').join(list).split('{vehicle}').join('KW26ABC').split('{driver}').join('@Driver Name') + (kind ? '' : '');
};

function ClearQuoteAlert({ db, setError, setMessage }: { db: SupabaseClient; setError: (s: string) => void; setMessage: (s: string) => void }) {
  const [status, setStatus] = useState<{ send_now_requested: boolean; last_sent_at: string | null; last_error: string | null }>({ send_now_requested: false, last_sent_at: null, last_error: null });
  const [saved, setSaved] = useState<CQ | null>(null);
  const [draft, setDraft] = useState<CQ | null>(null);
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const { data, error: err } = await db.from('clearquote_alert_settings').select('enabled,send_time,message_template,line_template,all_done_template').eq('id', 1).single();
      if (err) throw err;
      setSaved(data as CQ); setDraft(data as CQ);
    } catch (e) {
      setError(String((e as { message?: string })?.message || e) + ' (run supabase/08_clearquote_alert.sql in the Supabase SQL Editor first)');
    }
  }
  async function loadStatus() {
    const { data } = await db.from('clearquote_alert_settings').select('send_now_requested,last_sent_at,last_error').eq('id', 1).maybeSingle();
    if (data) setStatus(data as typeof status);
  }
  useEffect(() => { void load(); void loadStatus(); const t = setInterval(() => void loadStatus(), 8000); return () => clearInterval(t); }, [db]);

  async function sendNow() {
    if (busy) return;
    if (!window.confirm('Send the ClearQuote message to the WhatsApp group now?\n\nIt shows today\'s outstanding vans and tags their drivers. It goes out within about a minute.')) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const { error: err } = await db.from('clearquote_alert_settings').update({ send_now_requested: true, last_error: null, updated_at: new Date().toISOString() }).eq('id', 1);
      if (err) throw err;
      setStatus(x => ({ ...x, send_now_requested: true, last_error: null }));
      setMessage('Queued. The message will be posted within about a minute.');
    } catch (e) {
      setError(String((e as { message?: string })?.message || e));
    } finally {
      setBusy(false);
    }
  }

  if (!draft || !saved) return null;
  const changed = JSON.stringify(draft) !== JSON.stringify(saved);

  async function save() {
    if (busy || !draft) return;
    setError(''); setMessage('');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.send_time)) { setError('Enter the time as HH:MM, for example 11:00.'); return; }
    if (!draft.message_template.trim() || !draft.line_template.trim() || !draft.all_done_template.trim()) { setError('The messages cannot be empty.'); return; }
    if (!draft.message_template.includes('{list}')) { setError('The outstanding message must include {list} so the unchecked vans are shown.'); return; }
    setBusy(true);
    try {
      const { data, error: err } = await db.from('clearquote_alert_settings').update({ ...draft, updated_at: new Date().toISOString() }).eq('id', 1).select('id');
      if (err) throw err;
      if (!data?.length) throw new Error('Nothing was saved.');
      setSaved(draft);
      setMessage('ClearQuote alert saved.');
    } catch (e) {
      setError(String((e as { message?: string })?.message || e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <section className="panel">
        <div className="panel-head"><h2>📋 ClearQuote Daily Check alert</h2><span>Posted once a day to the WhatsApp group</span></div>
        <div className="as-body">
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="checkbox" checked={draft.enabled} onChange={e => { setDraft({ ...draft, enabled: e.target.checked }); setMessage(''); }} />
            Send this alert automatically every day
          </label>
          <label style={{ display: 'grid', gap: 6, maxWidth: 200 }}>Time (UK)
            <input type="time" value={draft.send_time} onChange={e => setDraft({ ...draft, send_time: e.target.value || '11:00' })} />
          </label>
          <div className="as-chips">
            <button type="button" disabled={busy || status.send_now_requested} onClick={() => void sendNow()}>{status.send_now_requested ? 'Queued – sending…' : 'Send now'}</button>
          </div>
          <small>Last sent: {ukTime(status.last_sent_at)}{status.last_error ? ' · Last problem: ' + status.last_error : ''}</small>
          <p>At this time the group gets how many assigned vans have completed their ClearQuote Daily Check, and the vans that have not, with each driver tagged. Use *single asterisks* for bold.</p>
        </div>
      </section>
      {CQ_FIELDS.map(({ col, title, hint, chips }) => (
        <section className="panel" key={col}>
          <div className="panel-head"><h2>{title}</h2><span>{hint}</span></div>
          <div className="as-body">
            <div className="as-chips">
              {chips.map(([ph, h]) => <button key={ph} type="button" title={h} onClick={() => setDraft({ ...draft, [col]: draft[col] + ph })}>{ph}</button>)}
            </div>
            <textarea value={draft[col]} aria-label={title} onChange={e => { setDraft({ ...draft, [col]: e.target.value }); setMessage(''); }} />
            <div><small>Preview (example data)</small>
              <div className="as-preview">{cqPreview(draft[col], '', draft).split('\n').map((line, li) => <div key={li}>{line.split(/(\*[^*]+\*)/).map((p, i) => p.length > 2 && p.startsWith('*') && p.endsWith('*') ? <b key={i}>{p.slice(1, -1)}</b> : p)}</div>)}</div>
            </div>
          </div>
        </section>
      ))}
      <section className="panel"><div className="as-body"><div className="as-chips">
        <button className="as-primary" disabled={busy || !changed} type="button" onClick={() => void save()}>Save</button>
        <button disabled={busy || !changed} type="button" onClick={() => setDraft(saved)}>Undo changes</button>
      </div></div></section>
    </>
  );
}

type CQDone = { complete_enabled: boolean; complete_message: string };
function ClearQuoteComplete({ db, setError, setMessage }: { db: SupabaseClient; setError: (s: string) => void; setMessage: (s: string) => void }) {
  const [saved, setSaved] = useState<CQDone | null>(null);
  const [draft, setDraft] = useState<CQDone | null>(null);
  const [status, setStatus] = useState<{ complete_sent_at: string | null; complete_sent_date: string | null }>({ complete_sent_at: null, complete_sent_date: null });
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const { data, error: err } = await db.from('clearquote_alert_settings').select('complete_enabled,complete_message,complete_sent_at,complete_sent_date').eq('id', 1).single();
      if (err) throw err;
      const d = data as CQDone & typeof status;
      setSaved({ complete_enabled: d.complete_enabled, complete_message: d.complete_message });
      setDraft({ complete_enabled: d.complete_enabled, complete_message: d.complete_message });
      setStatus({ complete_sent_at: d.complete_sent_at, complete_sent_date: d.complete_sent_date });
    } catch (e) {
      setError(String((e as { message?: string })?.message || e) + ' (run supabase/11_clearquote_complete.sql in the Supabase SQL Editor first)');
    }
  }
  useEffect(() => { void load(); }, [db]);

  if (!draft || !saved) return null;
  const changed = JSON.stringify(draft) !== JSON.stringify(saved);

  async function save() {
    if (busy || !draft) return;
    setError(''); setMessage('');
    if (!draft.complete_message.trim()) { setError('The message cannot be empty.'); return; }
    if (draft.complete_enabled && !window.confirm('Switch this on?\n\nOnce every assigned van has a completed ClearQuote check today, the message is posted once to the WhatsApp group set up on the server.')) return;
    setBusy(true);
    try {
      const { data, error: err } = await db.from('clearquote_alert_settings').update({ ...draft, updated_at: new Date().toISOString() }).eq('id', 1).select('id');
      if (err) throw err;
      if (!data?.length) throw new Error('Nothing was saved.');
      setSaved(draft);
      setMessage('All vans checked alert saved.');
    } catch (e) {
      setError(String((e as { message?: string })?.message || e));
    } finally {
      setBusy(false);
    }
  }

  const preview = draft.complete_message.split('\\n').join('\n').split('{total}').join('16').split('{date}').join('23/12/2026').split('{time}').join('10:42').replace(/\*\*/g, '*');
  return (
    <>
      <section className="panel">
        <div className="panel-head"><h2>✅ All Vans Checked alert</h2><span>Posted once a day, as soon as the last van is done</span></div>
        <div className="as-body">
          <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input type="checkbox" checked={draft.complete_enabled} onChange={e => { setDraft({ ...draft, complete_enabled: e.target.checked }); setMessage(''); }} />
            Send this alert automatically
          </label>
          <small>Last sent: {status.complete_sent_at ? ukTime(status.complete_sent_at) : 'never'}</small>
          <p>When every van assigned today has a completed ClearQuote Daily Check, this message goes to its own WhatsApp group (separate from the outstanding-vans reminder). It is sent once a day. Use *single asterisks* for bold.</p>
        </div>
      </section>
      <section className="panel">
        <div className="panel-head"><h2>Message</h2><span>Shown when every van is checked</span></div>
        <div className="as-body">
          <div className="as-chips">
            {([['{total}', 'Vans assigned'], ['{date}', 'Date'], ['{time}', 'Time the last van was completed']] as [string, string][]).map(([ph, h]) => <button key={ph} type="button" title={h} onClick={() => setDraft({ ...draft, complete_message: draft.complete_message + ph })}>{ph}</button>)}
          </div>
          <textarea value={draft.complete_message} aria-label="All vans checked message" onChange={e => { setDraft({ ...draft, complete_message: e.target.value }); setMessage(''); }} />
          <div><small>Preview (example data)</small>
            <div className="as-preview">{preview.split('\n').map((line, li) => <div key={li}>{line.split(/(\*[^*]+\*)/).map((p, i) => p.length > 2 && p.startsWith('*') && p.endsWith('*') ? <b key={i}>{p.slice(1, -1)}</b> : p)}</div>)}</div>
          </div>
        </div>
      </section>
      <section className="panel"><div className="as-body"><div className="as-chips">
        <button className="as-primary" disabled={busy || !changed} type="button" onClick={() => void save()}>Save</button>
        <button disabled={busy || !changed} type="button" onClick={() => setDraft(saved)}>Undo changes</button>
      </div></div></section>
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
      {selected.startsWith('n:') && selected !== 'n:_switch' && <section className="panel">
        <div className="panel-head"><h2>Netradyne alert message</h2><span>Sent to the WhatsApp group</span></div>
        <div className="as-body">
          <p>Each alert type has its own message in the WhatsApp group. Use **bold** for bold text and press Enter for a new line. Placeholders: {PLACEHOLDERS.map(([p]) => p).join(' ')}</p>
        </div>
      </section>}
      {!selected && <section className="panel"><div className="panel-head"><h2>Communication Alerts</h2></div><div className="as-body"><p>Choose an alert from the menu on the left: Netradyne, Rota or ClearQuote.</p></div></section>}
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
      {selected === 'n:_switch' && <NetradyneSwitch db={db} setError={setError} setMessage={setMessage} />}
      {selected === 'c:daily' && <ClearQuoteAlert db={db} setError={setError} setMessage={setMessage} />}
      {selected === 'c:complete' && <ClearQuoteComplete db={db} setError={setError} setMessage={setMessage} />}
      {selected.startsWith('r:') && <RotaMessages db={db} only={selected.slice(2)} setError={setError} setMessage={setMessage} />}
    </section>
  );
}
