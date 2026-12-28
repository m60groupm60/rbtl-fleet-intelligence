'use client';
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

import DriverEditModal, { COLS, NEW_COLS, COLOR, LABEL, phone, valid, stOf, type Driver, type Status } from './DriverEditModal';

export default function DriverManagement({ db, focus }: { db: SupabaseClient; focus?: string }) {
  const [rows, setRows] = useState<Driver[]>([]);
  const [hasNew, setHasNew] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [editing, setEditing] = useState<{ driver?: Driver } | null>(null);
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

  const edit = (r?: Driver) => { setError(''); setMessage(''); setEditing({ driver: r }); };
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
      <div className="panel-head"><h2>Driver Details</h2><span>{visible.length} {({ all: 'drivers', active: 'active drivers', inactive: 'inactive drivers', offboarded: 'offboarded drivers', missing: 'active drivers missing a mobile', duplicate: 'drivers with a duplicate mobile' } as Record<string, string>)[filter]}</span></div>
      <div className="dm-tools">
        <div style={{ flex: '1 1 240px' }}><input aria-label="Search drivers" placeholder="Search drivers…" value={search} onChange={e => setSearch(e.target.value)} /></div>
        <div><select aria-label="Filter by status" value={filter} onChange={e => setFilter(e.target.value)}>{[['all', 'All statuses'], ['active', 'Active'], ['inactive', 'Inactive'], ['offboarded', 'Offboarded'], ['missing', 'Active, missing mobile'], ['duplicate', 'Duplicate mobile']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        <button disabled={busy} onClick={() => void load()}>Refresh</button>
        <button disabled={busy || !!editing} onClick={() => setBulk(v => !v)}>Import numbers</button>
        <button className="dm-primary" disabled={busy || bulk} onClick={() => edit()}>+ Add driver</button>
      </div>
      <div className="table-wrap"><table style={{ tableLayout: 'fixed', width: '100%', minWidth: 900 }}><colgroup>{[24, 10, 16, 14, 22, 8, 6].map((w, i) => <col key={i} style={{ width: w + '%' }} />)}</colgroup><thead><tr>{['Driver name', 'Nickname', 'Transporter ID', 'Mobile', 'Email', 'Status', 'Actions'].map((h, i) => <th key={i} style={i === 6 ? { textAlign: 'right' } : undefined}>{h}</th>)}</tr></thead>
        <tbody>{visible.map(r => {
          const n = phone(r.mobile_number || '');
          const st = stOf(r);
          return <tr key={r.id}>
            <td style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}><b>{r.driver_name}</b></td>
            <td>{r.nickname || <span className="dm-mute">—</span>}</td>
            <td title={r.transporter_id || ''} style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.transporter_id || <span className="dm-mute">—</span>}</td>
            <td>{!n ? <span className="dm-warn">Missing</span> : n}{duplicate(n, r.id) && <span className="dm-warn"> · Duplicate</span>}</td>
            <td title={r.email || ''} style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{r.email || <span className="dm-mute">—</span>}</td>
            <td>{dot(st)}</td>
            <td style={{ textAlign: 'right' }}>{valid(n) && <a className="dm-link dm-ico" title="WhatsApp" href={'https://wa.me/' + n.slice(1)} target="_blank" rel="noopener noreferrer">💬</a>}<button className="dm-ico" aria-label={'Edit ' + r.driver_name} title="Edit" disabled={busy || bulk} onClick={() => edit(r)}>✎</button></td>
          </tr>;
        })}</tbody></table></div>
      {busy && <p className="empty">Loading / saving…</p>}{!busy && !visible.length && <p className="empty">No matching drivers.</p>}
    </section>

    {editing && <DriverEditModal key={editing.driver?.id || 'new'} db={db} rows={rows} hasNew={hasNew} driver={editing.driver} onClose={() => setEditing(null)} onSaved={m => { setEditing(null); setMessage(m); void load(); }} />}

    {bulk && <div className="dm-overlay" role="dialog" aria-modal="true" onMouseDown={e => { if (e.target === e.currentTarget && !busy) setBulk(false); }}><div className="dm-modal">
      <b style={{ fontSize: 18 }}>Import mobile numbers</b>
      {error && <p className="error" role="alert" style={{ marginTop: 12 }}>{error}</p>}
      <p className="dm-sub">Paste two columns from Excel: Transporter ID and Mobile Number. CSV also accepted. Existing numbers will be updated; no drivers will be created.</p>
      <textarea rows={7} value={paste} onChange={e => setPaste(e.target.value)} placeholder={'Transporter ID\tMobile Number'} />
      <div className="dm-acts" style={{ marginTop: 14 }}><button disabled={busy} onClick={() => setBulk(false)}>Cancel</button><button disabled={busy} className="dm-primary" onClick={() => void importNumbers()}>Import numbers</button></div>
    </div></div>}
  </section>;
}
