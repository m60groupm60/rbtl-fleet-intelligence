'use client';
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type Driver = { id: string | number; driver_name: string; mobile_number: string | null };
type Req = { id: string; driver_id: string; month: string; token: string; sent_at: string | null; send_error: string | null; remind_requested: boolean; reminded_at: string | null; submitted_at: string | null };
type Settings = { auto_send: boolean; send_day: number; send_time: string; message_template: string; reminder_template: string };

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const londonToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date());
const shiftMonth = (m: string, n: number) => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const monthTitle = (m: string) => MONTHS[Number(m.slice(5)) - 1] + ' ' + m.slice(0, 4);
const daysOf = (m: string) => { const [y, mo] = m.split('-').map(Number); const n = new Date(Date.UTC(y, mo, 0)).getUTCDate(); return Array.from({ length: n }, (_, i) => `${m}-${String(i + 1).padStart(2, '0')}`); };
const errText = (e: unknown) => String((e as { message?: string })?.message || e);

export default function Availability({ db }: { db: SupabaseClient }) {
  const [month, setMonth] = useState(() => shiftMonth(londonToday().slice(0, 7), 1));
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [reqs, setReqs] = useState<Req[]>([]);
  const [avail, setAvail] = useState<Record<string, Set<string>>>({});
  const [settings, setSettings] = useState<Settings | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState<Driver | null>(null);
  const [draft, setDraft] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');

  async function load() {
    setBusy(true);
    setError('');
    try {
      const days = daysOf(month);
      const [d, r, a, s] = await Promise.all([
        db.from('ops_drivers').select('id,driver_name,mobile_number').eq('active', true).order('driver_name').range(0, 999),
        db.from('availability_requests').select('*').eq('month', month).range(0, 999),
        db.from('driver_availability').select('driver_id,work_date,available').gte('work_date', days[0]).lte('work_date', days[days.length - 1]).range(0, 9999),
        db.from('availability_settings').select('*').eq('id', 1).maybeSingle(),
      ]);
      const first = d.error || r.error || a.error || s.error;
      if (first) throw first;
      setDrivers((d.data || []) as Driver[]);
      setReqs((r.data || []) as Req[]);
      const map: Record<string, Set<string>> = {};
      for (const row of a.data || []) {
        const k = String(row.driver_id);
        (map[k] ||= new Set());
        if (row.available) map[k].add(String(row.work_date));
      }
      setAvail(map);
      setSettings((s.data as Settings) || null);
    } catch (e) {
      setError(errText(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => { void load(); }, [db, month]);

  const reqOf = (id: string | number) => reqs.find(r => r.driver_id === String(id));
  const hasNumber = (d: Driver) => String(d.mobile_number || '').replace(/\D/g, '').length >= 8;

  function status(d: Driver) {
    const r = reqOf(d.id);
    if (!r) return { text: 'Not requested', color: '#94a3b8' };
    if (r.submitted_at) return { text: 'Submitted ' + new Date(r.submitted_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), color: '#4ade80' };
    if (r.send_error) return { text: r.send_error, color: '#f87171' };
    if (r.remind_requested) return { text: 'Reminder queued', color: '#fbbf24' };
    if (r.reminded_at) return { text: 'Reminded, no reply', color: '#fbbf24' };
    if (r.sent_at) return { text: 'Sent, no reply', color: '#fbbf24' };
    return { text: 'Queued to send', color: '#60a5fa' };
  }

  async function createRequests() {
    if (busy) return;
    const missing = drivers.filter(d => !reqOf(d.id));
    if (!missing.length) { setMessage('Every active driver already has a request for ' + monthTitle(month) + '.'); return; }
    if (!window.confirm(`Queue a WhatsApp availability request for ${monthTitle(month)} to ${missing.length} driver${missing.length === 1 ? '' : 's'}? They are sent from the server within about 5 minutes.`)) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const { error: err } = await db.from('availability_requests').insert(missing.map(d => ({ driver_id: String(d.id), month, ...(hasNumber(d) ? {} : { send_error: 'No mobile number' }) })));
      if (err) throw err;
      setMessage(`Queued ${missing.length} request${missing.length === 1 ? '' : 's'}. They will be sent within about 5 minutes.`);
      await load();
    } catch (e) { setError(errText(e)); setBusy(false); }
  }

  async function remind() {
    if (busy) return;
    const targets = reqs.filter(r => r.sent_at && !r.submitted_at && !r.send_error);
    if (!targets.length) { setMessage('Nobody is waiting to reply.'); return; }
    if (!window.confirm(`Send a reminder to ${targets.length} driver${targets.length === 1 ? '' : 's'} who have not replied?`)) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const { error: err } = await db.from('availability_requests').update({ remind_requested: true }).in('id', targets.map(t => t.id));
      if (err) throw err;
      setMessage(`Reminder queued for ${targets.length}. They will be sent within about 5 minutes.`);
      await load();
    } catch (e) { setError(errText(e)); setBusy(false); }
  }

  async function requestOne(d: Driver) {
    if (busy) return;
    if (!hasNumber(d)) { setError(d.driver_name + ' has no mobile number, so a WhatsApp request cannot be sent. Add one in Driver Details first.'); return; }
    if (!window.confirm(`Send ${d.driver_name} a WhatsApp request for the days they can work in ${monthTitle(month)}? It is sent from the server within about 5 minutes.`)) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const { error: err } = await db.from('availability_requests').insert({ driver_id: String(d.id), month });
      if (err) throw err;
      setMessage('Request queued for ' + d.driver_name + '. It will be sent within about 5 minutes.');
      await load();
    } catch (e) { setError(errText(e)); setBusy(false); }
  }

  async function remindOne(d: Driver) {
    const r = reqOf(d.id);
    if (!r || busy) return;
    if (!window.confirm(`Send ${d.driver_name} a reminder to submit their days for ${monthTitle(month)}?`)) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const { error: err } = await db.from('availability_requests').update({ remind_requested: true }).eq('id', r.id);
      if (err) throw err;
      setMessage('Reminder queued for ' + d.driver_name + '. It will be sent within about 5 minutes.');
      await load();
    } catch (e) { setError(errText(e)); setBusy(false); }
  }

  async function copyLink(d: Driver) {
    const r = reqOf(d.id);
    if (!r) return;
    try { await navigator.clipboard.writeText(window.location.origin + '/availability/' + r.token); setMessage('Link copied for ' + d.driver_name + '.'); }
    catch { setError('Could not copy the link.'); }
  }

  function openEdit(d: Driver) { setEditing(d); setDraft(new Set(avail[String(d.id)] || [])); setError(''); setMessage(''); }

  async function saveEdit() {
    if (!editing || busy) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const now = new Date().toISOString();
      const { error: err } = await db.from('driver_availability').upsert(daysOf(month).map(day => ({ driver_id: String(editing.id), work_date: day, available: draft.has(day), updated_at: now, updated_by: 'manager' })), { onConflict: 'driver_id,work_date' });
      if (err) throw err;
      // Update the rota for the days that changed (available -> IN, not available -> OFF). Cancelled (CX) days stay as they are.
      const before = avail[String(editing.id)] || new Set<string>();
      const changed = daysOf(month).filter(day => before.has(day) !== draft.has(day));
      if (changed.length) {
        const { data: ex, error: exErr } = await db.from('ops_rota').select('rota_date,status').eq('driver_id', String(editing.id)).in('rota_date', changed);
        if (exErr) throw exErr;
        const cx = new Set((ex || []).filter(r => r.status === 'CX').map(r => String(r.rota_date)));
        const rows = changed.filter(day => !cx.has(day)).map(day => ({ driver_id: editing.id, rota_date: day, status: draft.has(day) ? 'IN' : 'OFF' }));
        if (rows.length) {
          const { error: rotaErr } = await db.from('ops_rota').upsert(rows, { onConflict: 'driver_id,rota_date' });
          if (rotaErr) throw rotaErr;
        }
      }
      setEditing(null);
      setMessage('Saved availability and updated the rota for ' + editing.driver_name + '.');
      await load();
    } catch (e) { setError(errText(e)); setBusy(false); }
  }

  async function saveSettings() {
    if (!settings || busy) return;
    setBusy(true); setError(''); setMessage('');
    try {
      const { error: err } = await db.from('availability_settings').update({ auto_send: settings.auto_send, send_day: settings.send_day, send_time: settings.send_time, updated_at: new Date().toISOString() }).eq('id', 1);
      if (err) throw err;
      setMessage('Settings saved.');
    } catch (e) { setError(errText(e)); }
    setBusy(false);
  }

  const visible = drivers.filter(d => d.driver_name.toLowerCase().includes(search.toLowerCase()));
  const submitted = reqs.filter(r => r.submitted_at).length;
  const total = daysOf(month).length;
  const first = (() => { const [y, m] = month.split('-').map(Number); return (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7; })();

  return (
    <section className="av">
      <style>{`.av{min-width:0;margin-top:18px}.av button{cursor:pointer;border:1px solid #64748b;border-radius:7px;padding:8px 12px;background:transparent;color:inherit;font-size:13px}.av button:disabled{opacity:.5;cursor:not-allowed}.av .av-primary{background:#2563eb;border-color:#2563eb;color:#fff}.av .av-tools{display:flex;gap:8px;flex-wrap:wrap;align-items:center;padding:14px 16px}.av input:not([type=checkbox]),.av textarea{box-sizing:border-box;padding:8px;border:1px solid #64748b;border-radius:7px;background:transparent;color:inherit;font:inherit}.av textarea{width:100%;min-height:70px}.av td,.av th{white-space:nowrap}.av .av-overlay{position:fixed;inset:0;z-index:1000;background:#000a;display:grid;place-items:center;padding:16px;overflow:auto}.av .av-modal{width:min(440px,100%);max-height:92vh;overflow:auto;background:#16233a;margin:0}.av .av-cal{display:grid;grid-template-columns:repeat(7,1fr);gap:5px;padding:16px}.av .av-cal b{text-align:center;font-size:11px;color:#94a3b8}.av .av-day{aspect-ratio:1;padding:0!important;font-weight:700}.av .av-day.on{background:#174b38;border-color:#4ade80;color:#8de7b5}.av .av-set{display:grid;gap:12px;padding:16px}.av label{display:flex;flex-direction:column;gap:5px;font-size:12px}`}</style>
      {error && <p className="error" role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <section className="panel">
        <div className="panel-head"><h2>Driver availability</h2><span>{submitted} of {reqs.length || drivers.length} submitted</span></div>
        <div className="av-tools">
          <button disabled={busy} onClick={() => setMonth(m => shiftMonth(m, -1))}>‹</button>
          <strong style={{ minWidth: 130, textAlign: 'center' }}>{monthTitle(month)}</strong>
          <button disabled={busy} onClick={() => setMonth(m => shiftMonth(m, 1))}>›</button>
          <input aria-label="Search drivers" placeholder="Search drivers…" value={search} onChange={e => setSearch(e.target.value)} />
          <span style={{ flex: 1 }} />
          <button className="av-primary" disabled={busy} onClick={() => void createRequests()}>Send request to all drivers</button>
          <button disabled={busy} onClick={() => void remind()}>Remind non-responders</button>
        </div>
        <div className="table-wrap">
          <table>
            <thead><tr>{['Driver', 'Status', 'Days available', 'Actions'].map(h => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>
              {visible.map(d => {
                const st = status(d); const set = avail[String(d.id)]; const r = reqOf(d.id);
                return (
                  <tr key={String(d.id)}>
                    <td><b>{d.driver_name}</b>{!hasNumber(d) && <span style={{ color: '#d97706' }}> · no mobile</span>}</td>
                    <td style={{ color: st.color, fontWeight: 700 }}>{st.text}</td>
                    <td>{set ? `${set.size} of ${total}` : '—'}</td>
                    <td><div style={{ display: 'flex', gap: 6 }}>{!r && <button className="av-primary" disabled={busy} onClick={() => void requestOne(d)}>Request days</button>}{r && r.sent_at && !r.submitted_at && !r.send_error && !r.remind_requested && <button disabled={busy} onClick={() => void remindOne(d)}>Remind</button>}<button disabled={busy} onClick={() => openEdit(d)}>Edit days</button>{r && <button disabled={busy} onClick={() => void copyLink(d)}>Copy link</button>}</div></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!visible.length && !busy && <p className="empty">No drivers.</p>}
        </div>
        <p className="muted" style={{ padding: '0 16px 14px' }}>Requests are sent from the server by WhatsApp. When a driver submits, the rota is filled in automatically (IN for days they can work, OFF for the rest; cancelled CX days are left alone). Once submitted, only a manager can change their days (Edit days).</p>
      </section>

      {settings && (
        <section className="panel">
          <div className="panel-head"><h2>Automatic sending</h2></div>
          <div className="av-set">
            <label style={{ flexDirection: 'row', alignItems: 'center', gap: 8, fontSize: 14 }}>
              <input type="checkbox" checked={settings.auto_send} onChange={e => setSettings({ ...settings, auto_send: e.target.checked })} />
              Automatically send next month's request every month
            </label>
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
              <label>Day of the month (1-28)<input type="number" min={1} max={28} value={settings.send_day} onChange={e => setSettings({ ...settings, send_day: Math.min(28, Math.max(1, Number(e.target.value) || 1)) })} /></label>
              <label>Time (UK)<input type="time" value={settings.send_time} onChange={e => setSettings({ ...settings, send_time: e.target.value || '09:00' })} /></label>
            </div>
            <label>Request message ({'{name} {month} {link}'})<textarea value={settings.message_template} onChange={e => setSettings({ ...settings, message_template: e.target.value })} /></label>
            <label>Reminder message<textarea value={settings.reminder_template} onChange={e => setSettings({ ...settings, reminder_template: e.target.value })} /></label>
            <div><button className="av-primary" disabled={busy} onClick={() => void saveSettings()}>Save settings</button><small style={{ marginLeft: 10 }}>Edit the request and reminder wording under Communications → Communication Alerts.</small></div>
          </div>
        </section>
      )}

      {editing && (
        <div className="av-overlay" role="dialog" aria-modal="true" onMouseDown={e => { if (e.target === e.currentTarget && !busy) setEditing(null); }}>
          <section className="panel av-modal">
            <div className="panel-head"><h2>{editing.driver_name} · {monthTitle(month)}</h2></div>
            {error && <p className="error" role="alert" style={{ margin: 16 }}>{error}</p>}
            <div className="av-cal">
              {WEEK.map(w => <b key={w}>{w}</b>)}
              {Array.from({ length: first }, (_, i) => <div key={'e' + i} />)}
              {daysOf(month).map((day, i) => (
                <button key={day} type="button" className={'av-day' + (draft.has(day) ? ' on' : '')} onClick={() => setDraft(p => { const n = new Set(p); if (n.has(day)) n.delete(day); else n.add(day); return n; })}>{i + 1}</button>
              ))}
            </div>
            <div className="av-tools">
              <button className="av-primary" disabled={busy} onClick={() => void saveEdit()}>Save</button>
              <button disabled={busy} onClick={() => setDraft(new Set(daysOf(month)))}>Select all</button>
              <button disabled={busy} onClick={() => setDraft(new Set())}>Clear</button>
              <button disabled={busy} onClick={() => setEditing(null)}>Cancel</button>
              <span className="muted">{draft.size} selected</span>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
