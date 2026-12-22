'use client';
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

const DEFAULT_TEMPLATE = '{driver} | {vehicle} | {alert}';
const SAMPLE = { vehicle: 'KW26ABC', alert: 'Speeding Alert', emoji: '🚨' };
const PLACEHOLDERS: [string, string][] = [
  ['{emoji}', 'Changes per alert type'],
  ['{driver}', 'Tags the driver'],
  ['{vehicle}', 'Registration'],
  ['{alert}', 'Alert type'],
];

function Preview({ template }: { template: string }) {
  const parts = template.split('\\n').join('\n').split(/(\{emoji\}|\{driver\}|\{vehicle\}|\{alert\})/);
  return (
    <div className="as-preview">
      {parts.map((p, i) =>
        p === '{driver}' ? <span key={i} className="as-tag">@Driver Name</span>
        : p === '{vehicle}' ? SAMPLE.vehicle
        : p === '{alert}' ? SAMPLE.alert
        : p === '{emoji}' ? SAMPLE.emoji
        : p
      )}
    </div>
  );
}

export default function AlertSettings({ db }: { db: SupabaseClient }) {
  const [template, setTemplate] = useState(DEFAULT_TEMPLATE);
  const [saved, setSaved] = useState(DEFAULT_TEMPLATE);
  const [updatedAt, setUpdatedAt] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function load() {
    setBusy(true);
    setError('');
    try {
      const { data, error: err } = await db.from('alert_template').select('template,updated_at').eq('id', 1).maybeSingle();
      if (err) throw err;
      const t = data?.template?.trim() ? data.template : DEFAULT_TEMPLATE;
      setTemplate(t);
      setSaved(t);
      setUpdatedAt(data?.updated_at || '');
    } catch (e) {
      setError(String((e as { message?: string })?.message || e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => { void load(); }, [db]);

  async function save() {
    if (busy) return;
    setError('');
    setMessage('');
    if (!template.trim()) { setError('The message cannot be empty.'); return; }
    setBusy(true);
    try {
      const stamp = new Date().toISOString();
      const { data, error: err } = await db.from('alert_template').update({ template, updated_at: stamp }).eq('id', 1).select('id');
      if (err) throw err;
      if (!data?.length) throw new Error('Nothing was saved. Run supabase/05_alert_template.sql in the Supabase SQL Editor first.');
      setSaved(template);
      setUpdatedAt(stamp);
      setMessage('Saved. New alerts will use this wording within about 5 minutes.');
    } catch (e) {
      setError(String((e as { message?: string })?.message || e));
    } finally {
      setBusy(false);
    }
  }

  const changed = template !== saved;
  const noDriver = !template.includes('{driver}');

  return (
    <section className="as">
      <style>{`.as{min-width:0}.as .as-body{padding:20px;display:grid;gap:18px}.as textarea{box-sizing:border-box;width:100%;min-height:110px;padding:12px;border:1px solid #64748b;border-radius:9px;background:transparent;color:inherit;font:inherit;resize:vertical}.as .as-chips{display:flex;gap:8px;flex-wrap:wrap}.as button{cursor:pointer;border:1px solid #64748b;border-radius:7px;padding:8px 12px;background:transparent;color:inherit;font-size:13px}.as button:disabled{opacity:.5;cursor:not-allowed}.as .as-primary{background:#2563eb;border-color:#2563eb;color:#fff}.as .as-preview{white-space:pre-wrap;padding:14px;border:1px dashed #64748b;border-radius:9px;background:#0b141f;color:#e2e8f0}.as .as-tag{color:#53bdeb;font-weight:700}.as .as-warn{color:#d97706}.as small{opacity:.75}`}</style>
      {error && <p className="error" role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <section className="panel">
        <div className="panel-head"><h2>WhatsApp alert message</h2><span>{updatedAt ? 'Last saved ' + new Date(updatedAt).toLocaleString('en-GB') : 'Default wording'}</span></div>
        <div className="as-body">
          <div>
            <p>This is the message posted to the WhatsApp group for each new Netradyne alert (speeding, distracted driving, following distance, sign and signal violations). Click a placeholder to add it. Write <code>\n</code> for a new line.</p>
            <div className="as-chips">
              {PLACEHOLDERS.map(([ph, hint]) => (
                <button key={ph} type="button" title={hint} onClick={() => setTemplate(t => t + ph)}>{ph} <small>{hint}</small></button>
              ))}
            </div>
          </div>
          <label>Message wording
            <textarea value={template} onChange={e => { setTemplate(e.target.value); setMessage(''); }} aria-label="Message wording" />
          </label>
          {noDriver && <small className="as-warn">No {'{driver}'} in the message, so the driver will not be tagged.</small>}
          <div>
            <small>Preview (example data)</small>
            <Preview template={template} />
          </div>
          <div className="as-chips">
            <button className="as-primary" disabled={busy || !changed} type="button" onClick={() => void save()}>Save message</button>
            <button disabled={busy || template === DEFAULT_TEMPLATE} type="button" onClick={() => setTemplate(DEFAULT_TEMPLATE)}>Reset to default</button>
            <button disabled={busy || !changed} type="button" onClick={() => setTemplate(saved)}>Undo changes</button>
          </div>
        </div>
      </section>
    </section>
  );
}
