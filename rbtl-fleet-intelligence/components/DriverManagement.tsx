'use client';
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type Status = 'active' | 'inactive' | 'offboarded';
type Driver = {
  id: string; driver_name: string; nickname?: string | null; email: string | null; transporter_id: string | null; mobile_number: string | null;
  notes: string | null; active: boolean; status?: string | null; deactivated_at?: string | null; deactivation_reason?: string | null;
};
type Form = { driver_name: string; nickname: string; email: string; transporter_id: string; mobile_number: string; notes: string; status: Status; reason: string };
const blank: Form = { driver_name: '', nickname: '', email: '', transporter_id: '', mobile_number: '', notes: '', status: 'active', reason: '' };
const COLS = 'id,driver_name,email,transporter_id,mobile_number,notes,active';
const NEW_COLS = ',nickname,status,deactivated_at,deactivation_reason';

function phone(raw: string) {
  let n = raw.trim().replace(/[\s().-]/g, '');
  if (n.startsWith('00')) n = '+' + n.slice(2);
  if (/^07\d{9}$/.test(n)) n = '+44' + n.slice(1);
  if (/^447\d{9}$/.test(n)) n = '+' + n;
  return n;
}
const valid = (n: string) => /^\+[1-9]\d{7,14}$/.test(n) && (!n.startsWith('+44') || /^\+447\d{9}$/.test(n));
const stOf = (d: Driver): Status => (d.active ? 'active' : d.status === 'offboarded' ? 'offboarded' : 'inactive');
const COLOR: Record<Status, string> = { active: '#4ade80', inactive: '#fbbf24', offboarded: '#f87171' };
const LABEL: Record<Status, string> = { active: 'Active', inactive: 'Inactive', offboarded: 'Offboarded' };
const initials = (s: string) => s.trim().split(/\s+/).filter((_, i, a) => i === 0 || i === a.length - 1).map(t => t[0] || '').join('').toUpperCase();

export default function DriverManagement({ db, focus }: { db: SupabaseClient; focus?: string }) {
  const [rows, setRows] = useState<Driver[]>([]);
  const [hasNew, setHasNew] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(blank);
  const [bulk, setBulk] = useState(false);
  const [paste, setPaste] = useState('');

  async function load() {
    setBusy(true); setError('');
    try {
      const all: Driver[] = [];
      let cols = COLS + NEW_COLS;
      let newCols = true;
      for (let offset = 0; ; offset += 500) {
        let res: { data: unknown; error: { message: string } | null } = await db.from('ops_drivers').select(cols).order('driver_name').order('id').range(offset, offset + 499);
        if (res.error && newCols && /column|nickname|status|deactivat/i.test(res.error.message)) { newCols = false; cols = COLS; res = await db.from('ops_drivers').select(cols).order('driver_name').order('id').range(offset, offset + 499); }
        if (res.error) throw res.error;
        const part = (res.data as Driver[]) || [];
        all.push(...part);
        if (part.length < 500) break;
      }
      setRows(all); setHasNew(newCols);
    } catch (e) { setError(String((e as { message?: string })?.message || e)); } finally { setBusy(false); }
  }
  useEffect(() => { void load(); }, [db]);
  useEffect(() => { if (focus) { setSearch(focus); setFilter('all'); } }, [focus]);

  const duplicate = (n: string, id: string) => !!n && rows.some(r => r.id !== id && phone(r.mobile_number || '') === n);
  const visible = rows.filter(r => {
    const st = stOf(r);
    const ok = filter === 'all' || filter === st || (filter === 'missing' && st === 'active' && !r.mobile_number) || (filter === 'duplicate' && duplicate(phone(r.mobile_number || ''), r.id));
    return ok && [r.driver_name, r.nickname, r.email, r.transporter_id, r.mobile_number].join(' ').toLowerCase().includes(search.toLowerCase());
  });

  function edit(r?: Driver) {
    setError(''); setMessage(''); setEditing(r?.id || 'new');
    setForm(r ? { driver_name: r.driver_name, nickname: r.nickname || '', email: r.email || '', transporter_id: r.transporter_id || '', mobile_number: r.mobile_number || '', notes: r.notes || '', status: stOf(r), reason: r.deactivation_reason || '' } : { ...blank });
  }
  async function save() {
    if (!editing || busy) return;
    setError(''); setMessage('');
    const n = phone(form.mobile_number);
    if (!form.driver_name.trim()) { setError('Enter a driver name.'); return; }
    if (n && !valid(n)) { setError('Enter a valid mobile number, including country code if not UK.'); return; }
    if (duplicate(n, editing)) { setError('This mobile number is already assigned to another driver.'); return; }
    const tid = form.transporter_id.trim();
    if (tid && rows.some(r => r.id !== editing && r.transporter_id?.trim().toLowerCase() === tid.toLowerCase())) { setError('Transporter ID already exists.'); return; }
    setBusy(true);
    try {
      const isActive = form.status === 'active';
      const prev = rows.find(r => r.id === editing);
      const payload: Record<string, unknown> = { driver_name: form.driver_name.trim(), email: form.email.trim() || null, transporter_id: tid || null, mobile_number: n || null, notes: form.notes.trim() || null, active: isActive };
      if (hasNew) {
        payload.nickname = form.nickname.trim() || null;
        payload.status = form.status;
        payload.deactivated_at = isActive ? null : (prev && !prev.active && prev.deactivated_at) || new Date().toISOString();
        payload.deactivation_reason = isActive ? null : form.reason.trim() || null;
      }
      const q = editing === 'new' ? db.from('ops_drivers').insert(payload) : db.from('ops_drivers').update(payload).eq('id', editing);
      const { error: e } = await q.select('id').single();
      if (e) throw e;
      setEditing(null); setMessage('Driver saved.'); await load();
    } catch (e) { setError(String((e as { message?: string })?.message || e)); } finally { setBusy(false); }
  }
  async function importNumbers() {
    if (busy) return;
    setError(''); setMessage('');
    const lines = paste.trim().split(/\r?\n/).filter(Boolean);
    const updates = new Map<string, string>();
    try {
      for (const [i, line] of lines.entries()) {
        const cells = line.split(/\t|,/).map(s => s.trim().replace(/^"|"$/g, ''));
        if (i === 0 && /transporter.?id/i.test(cells[0])) continue;
        if (cells.length !== 2) throw Error('Line ' + (i + 1) + ': expected transporter ID and mobile number.');
        const matches = rows.filter(r => r.transporter_id?.trim().toLowerCase() === cells[0].toLowerCase());
        if (matches.length !== 1) throw Error('Line ' + (i + 1) + ': transporter ID missing or ambiguous.');
        const n = phone(cells[1]);
        if (!valid(n) || updates.has(matches[0].id)) throw Error('Line ' + (i + 1) + ': invalid number or repeated driver.');
        updates.set(matches[0].id, n);
      }
      if (!updates.size) throw Error('No numbers to import.');
      for (const [id, n] of updates) {
        if (rows.some(r => r.id !== id && phone(r.mobile_number || '') === n) || [...updates].some(([other, v]) => other !== id && v === n)) throw Error('Duplicate mobile number: ' + n);
      }
    } catch (e) { setError(String(e)); return; }
    setBusy(true);
    let count = 0;
    try {
      for (const [id, n] of updates) {
        const { error: e } = await db.from('ops_drivers').update({ mobile_number: n }).eq('id', id).select('id').single();
        if (e) throw e;
        count++;
      }
      setBulk(false); setPaste(''); setMessage(`${count} mobile numbers imported.`); await load();
    } catch (e) { await load(); setError(`${count} records saved before import stopped: ${String((e as { message?: string })?.message || e)}`); } finally { setBusy(false); }
  }

  const dot = (st: Status) => <span className="dm-st"><i style={{ background: COLOR[st] }} /><span style={{ color: COLOR[st] }}>{LABEL[st]}</span></span>;
  return <section className="dm">
    <style>{`.dm{min-width:0}.dm .dm-sub{margin:-4px 0 14px;color:#94a3b8;font-size:13px}.dm .dm-tools{display:flex;gap:10px;flex-wrap:wrap;align-items:center;padding:14px 16px}.dm button,.dm a.dm-link{cursor:pointer;border:1px solid #64748b;border-radius:8px;padding:7px 12px;background:transparent;color:inherit;text-decoration:none;font:inherit;font-size:13px}.dm button:disabled{opacity:.5;cursor:not-allowed}.dm .dm-primary{background:#2563eb;color:#fff;border-color:#2563eb}.dm input:not([type=radio]),.dm select,.dm textarea{box-sizing:border-box;min-width:0;width:100%;padding:9px 14px;border:1px solid #64748b;border-radius:999px;background:transparent;color:inherit;font:inherit}.dm textarea{border-radius:14px}.dm input[readonly]{opacity:.55}.dm select option{color:#e2e8f0;background:#1e293b}.dm label{display:flex;flex-direction:column;gap:6px;font-size:13px}.dm table th{padding:6px 14px;font-size:12px;text-transform:none;letter-spacing:0;font-weight:500;color:#94a3b8}.dm table td{padding:7px 14px;white-space:nowrap;font-size:13px}.dm .dm-st{display:inline-flex;align-items:center;gap:7px}.dm .dm-st i{width:8px;height:8px;border-radius:50%;display:inline-block}.dm .dm-warn{color:#fbbf24}.dm .dm-mute{color:#64748b;letter-spacing:2px}.dm .dm-ico{border:0!important;padding:4px 8px!important;font-size:15px!important}.dm .dm-overlay{position:fixed;inset:0;z-index:1000;background:#000a;display:grid;place-items:center;padding:16px;overflow:auto}.dm .dm-modal{width:min(520px,100%);max-height:92vh;overflow:auto;background:#16233a;border:1px solid #334155;border-radius:16px;padding:20px}.dm .dm-av{width:46px;height:46px;border-radius:50%;background:#243450;display:grid;place-items:center;font-weight:700}.dm .dm-fields{display:grid;gap:14px;margin:16px 0;padding:16px 0;border-top:1px solid #334155;border-bottom:1px solid #334155}.dm .dm-radio{flex-direction:row;align-items:baseline;gap:10px;cursor:pointer}.dm .dm-radio input{width:auto;margin:0}.dm .dm-acts{display:flex;gap:8px;justify-content:flex-end}`}</style>
    <p className="dm-sub">Manage driver information and employment status. This is the main place to view and edit drivers; the Amazon Roster page only compares Amazon's records with these.</p>
    {error && !editing && !bulk && <p className="error" role="alert">{error}</p>}{message && <p role="status">{message}</p>}
    <section className="panel">
      <div className="panel-head"><h2>Driver Details</h2><span>{visible.length} drivers</span></div>
      <div className="dm-tools">
        <div style={{ flex: '1 1 240px' }}><input aria-label="Search drivers" placeholder="Search drivers…" value={search} onChange={e => setSearch(e.target.value)} /></div>
        <div><select aria-label="Filter by status" value={filter} onChange={e => setFilter(e.target.value)}>{[['all', 'All statuses'], ['active', 'Active'], ['inactive', 'Inactive'], ['offboarded', 'Offboarded'], ['missing', 'Active, missing mobile'], ['duplicate', 'Duplicate mobile']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        <button onClick={() => setReveal(v => !v)}>{reveal ? 'Hide contact details' : 'Show contact details'}</button>
        <button disabled={busy} onClick={() => void load()}>Refresh</button>
        <button disabled={busy || !!editing} onClick={() => setBulk(v => !v)}>Import numbers</button>
        <button className="dm-primary" disabled={busy || bulk} onClick={() => edit()}>+ Add driver</button>
      </div>
      <div className="table-wrap"><table><thead><tr>{['Driver name', 'Nickname', 'Mobile', 'Email', 'Status', ''].map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
        <tbody>{visible.map(r => {
          const n = phone(r.mobile_number || '');
          const st = stOf(r);
          return <tr key={r.id}>
            <td><b>{r.driver_name}</b></td>
            <td>{r.nickname || <span className="dm-mute">—</span>}</td>
            <td>{!n ? <span className="dm-warn">Missing</span> : reveal ? n : <span className="dm-mute">•••••</span>}{duplicate(n, r.id) && <span className="dm-warn"> · Duplicate</span>}</td>
            <td>{!r.email ? <span className="dm-mute">—</span> : reveal ? r.email : <span className="dm-mute">•••••</span>}</td>
            <td>{dot(st)}</td>
            <td style={{ textAlign: 'right' }}>{valid(n) && <a className="dm-link dm-ico" title="WhatsApp" href={'https://wa.me/' + n.slice(1)} target="_blank" rel="noopener noreferrer">💬</a>}<button className="dm-ico" aria-label={'Edit ' + r.driver_name} title="Edit" disabled={busy || bulk} onClick={() => edit(r)}>✎</button></td>
          </tr>;
        })}</tbody></table></div>
      {busy && <p className="empty">Loading / saving…</p>}{!busy && !visible.length && <p className="empty">No matching drivers.</p>}
    </section>

    {editing && <div className="dm-overlay" role="dialog" aria-modal="true" onMouseDown={e => { if (e.target === e.currentTarget && !busy) setEditing(null); }}><div className="dm-modal">
      <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
        <div className="dm-av">{initials(form.driver_name) || '+'}</div>
        <div style={{ flex: 1 }}><b style={{ fontSize: 18 }}>{editing === 'new' ? 'Add driver' : 'Edit driver'}</b><div className="dm-sub" style={{ margin: 0 }}>{form.driver_name}</div></div>
        <button className="dm-ico" aria-label="Close" onClick={() => setEditing(null)}>✕</button>
      </div>
      {error && <p className="error" role="alert" style={{ marginTop: 12 }}>{error}</p>}
      <form onSubmit={e => { e.preventDefault(); void save(); }}>
        <div className="dm-fields">
          <label>Full name (Amazon)<input required readOnly={editing !== 'new'} value={form.driver_name} onChange={e => setForm(f => ({ ...f, driver_name: e.target.value }))} /></label>
          {hasNew && <label>Nickname / Display name<input value={form.nickname} onChange={e => setForm(f => ({ ...f, nickname: e.target.value }))} /></label>}
          <label>Mobile number<input type="tel" placeholder="Enter mobile number" value={form.mobile_number} onChange={e => setForm(f => ({ ...f, mobile_number: e.target.value }))} /></label>
          <label>Email address<input type="email" placeholder="Enter email address" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} /></label>
          <label>Transporter ID<input value={form.transporter_id} onChange={e => setForm(f => ({ ...f, transporter_id: e.target.value }))} /></label>
          <label>Management notes<textarea rows={3} value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} /></label>
        </div>
        <div style={{ display: 'grid', gap: 10 }}>
          <b style={{ fontSize: 14 }}>Driver status</b>
          {([['active', 'Available for rota and daily operations'], ['inactive', 'Temporarily unavailable'], ['offboarded', 'No longer working for RBTL']] as [Status, string][]).map(([k, d]) => <label key={k} className="dm-radio" style={hasNew || k === 'active' || k === 'inactive' ? undefined : { display: 'none' }}>
            <input type="radio" name="status" checked={form.status === k} disabled={!hasNew && k === 'offboarded'} onChange={() => setForm(f => ({ ...f, status: k }))} /><span style={{ color: COLOR[k], minWidth: 84 }}>{LABEL[k]}</span><span className="sm" style={{ color: '#94a3b8' }}>{d}</span>
          </label>)}
          {form.status !== 'active' && hasNew && <input placeholder="Reason (optional)" value={form.reason} onChange={e => setForm(f => ({ ...f, reason: e.target.value }))} />}
          {!hasNew && <p className="sm" style={{ color: '#94a3b8', margin: 0 }}>Offboarded, nickname and the deactivation reason need the latest database update (supabase/16_driver_details.sql).</p>}
        </div>
        <div className="dm-acts" style={{ marginTop: 18 }}><button type="button" disabled={busy} onClick={() => setEditing(null)}>Cancel</button><button className="dm-primary" disabled={busy} type="submit">Save changes</button></div>
      </form>
    </div></div>}

    {bulk && <div className="dm-overlay" role="dialog" aria-modal="true" onMouseDown={e => { if (e.target === e.currentTarget && !busy) setBulk(false); }}><div className="dm-modal">
      <b style={{ fontSize: 18 }}>Import mobile numbers</b>
      {error && <p className="error" role="alert" style={{ marginTop: 12 }}>{error}</p>}
      <p className="dm-sub">Paste two columns from Excel: Transporter ID and Mobile Number. CSV also accepted. Existing numbers will be updated; no drivers will be created.</p>
      <textarea rows={7} value={paste} onChange={e => setPaste(e.target.value)} placeholder={'Transporter ID\tMobile Number'} />
      <div className="dm-acts" style={{ marginTop: 14 }}><button disabled={busy} onClick={() => setBulk(false)}>Cancel</button><button disabled={busy} className="dm-primary" onClick={() => void importNumbers()}>Import numbers</button></div>
    </div></div>}
  </section>;
}
