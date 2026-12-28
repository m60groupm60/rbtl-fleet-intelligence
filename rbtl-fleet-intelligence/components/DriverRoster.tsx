'use client';
import { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type R = { person_id: string; name: string; amazon_status: string | null; email: string | null; phone: string | null; reserved_days: number | null; last_worked: string | null; updated_at: string | null };
type D = { id: string; driver_name: string; mobile_number: string | null; active: boolean };

const tokens = (s: unknown) => String(s || '').toUpperCase().replace(/['’`]/g, '').replace(/[^A-Z ]/g, ' ').split(/\s+/).filter(Boolean);
function lev1(x: string, y: string) {
  if (x === y) return true;
  if (Math.abs(x.length - y.length) > 1) return false;
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  if (x.length === y.length) return x.slice(i + 1) === y.slice(i + 1) || (x[i] === y[i + 1] && x[i + 1] === y[i] && x.slice(i + 2) === y.slice(i + 2));
  return x.length > y.length ? x.slice(i + 1) === y.slice(i) : y.slice(i + 1) === x.slice(i);
}
function similar(a: string[], b: string[]) {
  if (a.length >= 2 && b.length >= 2 && a[0] === b[0] && lev1(a[a.length - 1], b[b.length - 1])) return true;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (s.length >= 2 && s.every(t => l.includes(t))) return true;
  return a.length >= 2 && b.length >= 2 && a[a.length - 1] === b[b.length - 1] && (a[0].startsWith(b[0]) || b[0].startsWith(a[0])) && Math.min(a[0].length, b[0].length) >= 3;
}
function phone(raw: string) {
  let n = String(raw || '').trim().replace(/[\s().-]/g, '');
  if (n.startsWith('00')) n = '+' + n.slice(2);
  if (/^07\d{9}$/.test(n)) n = '+44' + n.slice(1);
  if (/^447\d{9}$/.test(n)) n = '+' + n;
  return n;
}
const valid = (n: string) => /^\+[1-9]\d{7,14}$/.test(n) && (!n.startsWith('+44') || /^\+447\d{9}$/.test(n));
const nameKey = (s: string) => tokens(s).join(' ');
const tidy = (s: string) => s.trim().split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
const ukDate = (s: string | null) => (s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : '—');

export default function DriverRoster({ db }: { db: SupabaseClient }) {
  const [roster, setRoster] = useState<R[]>([]);
  const [hub, setHub] = useState<D[]>([]);
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');

  async function load() {
    setBusy(true); setError('');
    try {
      const a = await db.from('amazon_roster').select('*').order('name').range(0, 999);
      if (a.error) throw a.error;
      const all: D[] = [];
      for (let o = 0; ; o += 500) {
        const b = await db.from('ops_drivers').select('id,driver_name,mobile_number,active').order('driver_name').order('id').range(o, o + 499);
        if (b.error) throw b.error;
        all.push(...((b.data as D[]) || []));
        if (!b.data || b.data.length < 500) break;
      }
      setRoster((a.data as R[]) || []); setHub(all);
    } catch (e) {
      setError(String((e as { message?: string })?.message || e));
    } finally { setBusy(false); }
  }
  useEffect(() => { void load(); }, []);

  const rows = useMemo(() => {
    const byPhone = new Map<string, D>();
    const byName = new Map<string, D>();
    for (const d of hub) {
      const n = phone(d.mobile_number || '');
      if (n) byPhone.set(n, d);
      if (!byName.has(nameKey(d.driver_name))) byName.set(nameKey(d.driver_name), d);
    }
    // matched by NAME (exact, then similar). A shared phone number alone is only shown as a hint, never used to match.
    return roster.map(r => {
      const d = byName.get(nameKey(r.name)) || hub.find(h => similar(tokens(h.driver_name), tokens(r.name))) || null;
      const n = phone(r.phone || '');
      const p = !d && n ? byPhone.get(n) || null : null;
      return { r, d, p };
    }).sort((x, y) => (y.r.last_worked || '').localeCompare(x.r.last_worked || '') || (y.r.reserved_days || 0) - (x.r.reserved_days || 0) || x.r.name.localeCompare(y.r.name));
  }, [roster, hub]);

  const visible = rows.filter(({ r, d }) => {
    const f = filter;
    const ok = f === 'all' || (f === 'active' && d?.active) || (f === 'inactive' && d && !d.active) || (f === 'missing' && !d) || (f === 'amazon' && r.amazon_status === 'ACTIVE') || (f === 'recent' && !!r.last_worked && r.last_worked >= new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10));
    return ok && [r.name, d?.driver_name].join(' ').toLowerCase().includes(search.toLowerCase());
  });
  const stats: [string, number][] = [['ON AMAZON ROSTER', rows.length], ['ACTIVE IN HUB', rows.filter(x => x.d?.active).length], ['INACTIVE IN HUB', rows.filter(x => x.d && !x.d.active).length], ['NOT IN HUB', rows.filter(x => !x.d).length]];
  const synced = roster.map(r => r.updated_at || '').sort().pop();

  async function setActive(id: string, active: boolean) {
    setSaving(id); setError('');
    const { error: e } = await db.from('ops_drivers').update({ active }).eq('id', id);
    if (e) setError(e.message); else setHub(h => h.map(d => (d.id === id ? { ...d, active } : d)));
    setSaving('');
  }
  async function addDriver(r: R, active: boolean) {
    setSaving(r.person_id); setError('');
    let n = phone(r.phone || '');
    if (n && (!valid(n) || hub.some(h => phone(h.mobile_number || '') === n))) n = '';
    const { data, error: e } = await db.from('ops_drivers').insert({ driver_name: tidy(r.name), email: r.email || null, mobile_number: n || null, active, notes: 'Added from Amazon roster ' + new Date().toISOString().slice(0, 10) }).select('id,driver_name,mobile_number,active').single();
    if (e) setError(e.message); else if (data) setHub(h => [...h, data as D]);
    setSaving('');
  }

  return <section className="dr">
    <style>{`.dr{min-width:0}.dr .dr-tools{display:flex;gap:10px;flex-wrap:wrap;align-items:center;padding:14px 16px}.dr input,.dr select{box-sizing:border-box;padding:8px 10px;border:1px solid #64748b;border-radius:7px;background:transparent;color:inherit}.dr select option{color:#e2e8f0;background:#1e293b}.dr button{cursor:pointer;border:1px solid #64748b;border-radius:7px;padding:4px 10px;background:transparent;color:inherit;font-size:12px;white-space:nowrap}.dr button:disabled{opacity:.5;cursor:not-allowed}.dr table th,.dr table td{padding:7px 14px;white-space:nowrap}.dr .on{background:#16a34a;border-color:#16a34a;color:#fff}.dr .off{background:#475569;border-color:#475569;color:#e2e8f0}.dr .sm{color:#94a3b8;font-size:12px}.dr .warn{color:#d97706;font-weight:700}`}</style>
    <section className="metrics" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))' }}>{stats.map(([l, v]) => <div key={l}><small>{l}</small><strong>{v}</strong></div>)}</section>
    {error && <p className="error" role="alert">{error}</p>}
    <section className="panel"><div className="panel-head"><h2>Driver roster (from Amazon)</h2><span>{visible.length} drivers</span></div>
      <div className="dr-tools">
        <input aria-label="Search" placeholder="Search name…" value={search} onChange={e => setSearch(e.target.value)} style={{ flex: '1 1 220px' }} />
        <select aria-label="Filter" value={filter} onChange={e => setFilter(e.target.value)}>{[['all', 'All drivers'], ['recent', 'Worked for you in last 30 days'], ['amazon', 'Amazon status Active'], ['active', 'Active in hub'], ['inactive', 'Inactive in hub'], ['missing', 'Not in hub yet']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
        <button disabled={busy} onClick={() => void load()}>Refresh</button>
        <span className="sm">{synced ? 'Amazon list last updated ' + new Date(synced).toLocaleString('en-GB') : 'Amazon list not loaded yet'}</span>
      </div>
      <div className="table-wrap"><table><thead><tr>{['Driver', 'Amazon status', 'Days reserved (4 wks)', 'Last worked for you', 'In hub as', 'Hub status'].map(h => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{visible.map(({ r, d, p }) => <tr key={r.person_id}>
          <td><b>{tidy(r.name)}</b></td>
          <td>{r.amazon_status || '—'}</td>
          <td>{r.reserved_days ?? 0}</td>
          <td>{ukDate(r.last_worked)}</td>
          <td>{d ? (nameKey(d.driver_name) === nameKey(r.name) ? <span className="sm">same name</span> : d.driver_name) : <><span className="warn">Not in hub</span>{p && <span className="sm"> · same phone as {p.driver_name}</span>}</>}</td>
          <td>{d ? <button className={d.active ? 'on' : 'off'} disabled={saving === d.id} onClick={() => void setActive(d.id, !d.active)} title="Click to switch">{d.active ? 'Active' : 'Inactive'}</button>
            : <><button disabled={saving === r.person_id} onClick={() => void addDriver(r, true)}>Add as Active</button> <button disabled={saving === r.person_id} onClick={() => void addDriver(r, false)}>Add as Inactive</button></>}</td>
        </tr>)}</tbody></table></div>
      {busy && <p className="empty">Loading…</p>}
      {!busy && !roster.length && !error && <p className="empty">The Amazon list is empty. It is filled once a day from your Mac (after the Amazon pull).</p>}
    </section>
  </section>;
}
