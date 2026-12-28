'use client';
import { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type R = { person_id: string; name: string; amazon_status: string | null; reason_code?: string | null; onboarding_state?: string | null; email: string | null; phone: string | null; reserved_days: number | null; last_worked: string | null; updated_at: string | null };
type D = { id: string; driver_name: string; mobile_number: string | null; active: boolean; email: string | null; transporter_id: string | null; status?: string | null };
type Chg = { id: number; person_id: string; name: string; old_status: string | null; new_status: string | null; changed_at: string };
type Row = { r: R; d: D | null; p: D | null; amazonActive: boolean; mismatch: boolean; idle: boolean; noContact: boolean; gone: boolean };

const tokens = (s: unknown) => String(s || '').toUpperCase().replace(/['’`]/g, '').replace(/[^A-Z ]/g, ' ').split(/\s+/).filter(Boolean);
const nameKey = (s: string) => tokens(s).join(' ');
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
const tidy = (s: string) => s.trim().split(/\s+/).map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
const ukDate = (s: string | null | undefined) => (s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : '—');
const initials = (s: string) => tokens(s).filter((_, i, a) => i === 0 || i === a.length - 1).map(t => t[0]).join('');
const BASE_COLS = 'id,driver_name,mobile_number,active,email,transporter_id';

export default function DriverRoster({ db, go }: { db: SupabaseClient; go?: (tab: string, focus?: string) => void }) {
  const [roster, setRoster] = useState<R[]>([]);
  const [hub, setHub] = useState<D[]>([]);
  const [changes, setChanges] = useState<Chg[]>([]);
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState('');
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState('active');
  const [attn, setAttn] = useState('');
  const [reviewed, setReviewed] = useState<Set<string>>(new Set());
  const [lastMarked, setLastMarked] = useState<string[]>([]);
  const [menu, setMenu] = useState('');
  const [panel, setPanel] = useState('');

  async function load() {
    setBusy(true); setError('');
    try {
      const a = await db.from('amazon_roster').select('*').order('name').range(0, 999);
      if (a.error) throw a.error;
      const all: D[] = [];
      for (let o = 0; ; o += 500) {
        let b: { data: unknown; error: { message: string; code?: string } | null } = await db.from('ops_drivers').select(BASE_COLS + ',status').order('driver_name').order('id').range(o, o + 499);
        if (b.error && /column|status/i.test(b.error.message)) b = await db.from('ops_drivers').select(BASE_COLS).order('driver_name').order('id').range(o, o + 499);
        if (b.error) throw b.error;
        const part = (b.data as D[]) || [];
        all.push(...part);
        if (part.length < 500) break;
      }
      setRoster((a.data as R[]) || []); setHub(all);
      const c = await db.from('amazon_status_changes').select('id,person_id,name,old_status,new_status,changed_at').eq('acknowledged', false).order('changed_at', { ascending: false }).limit(50);
      setChanges(c.error ? [] : ((c.data as Chg[]) || []));
      const rv = await db.from('roster_reviews').select('review_key').limit(5000);
      setReviewed(new Set(rv.error ? [] : ((rv.data as { review_key: string }[]) || []).map(x => x.review_key)));
    } catch (e) {
      setError(String((e as { message?: string })?.message || e));
    } finally { setBusy(false); }
  }
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { setMenu(''); setPanel(''); } };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  const rows: Row[] = useMemo(() => {
    const byPhone = new Map<string, D>();
    const byName = new Map<string, D>();
    for (const d of hub) {
      const n = phone(d.mobile_number || '');
      if (n) byPhone.set(n, d);
      if (!byName.has(nameKey(d.driver_name))) byName.set(nameKey(d.driver_name), d);
    }
    const cut = new Date(Date.now() - 14 * 86400000).toISOString().slice(0, 10);
    const matchOf = (r: R) => byName.get(nameKey(r.name)) || hub.find(h => similar(tokens(h.driver_name), tokens(r.name))) || null;
    const covered = new Set<string>();
    for (const r of roster) if (r.amazon_status === 'ACTIVE') { const m = matchOf(r); if (m) covered.add(m.id); }
    return roster.map(r => {
      const d = matchOf(r);
      const n = phone(r.phone || '');
      const p = !d && n ? byPhone.get(n) || null : null;
      const amazonActive = r.amazon_status === 'ACTIVE';
      const gone = r.amazon_status === 'OFFBOARDED';
      // an old or duplicate Amazon account for someone who has a live Amazon account is not a real mismatch
      const dupe = !!d && !amazonActive && covered.has(d.id);
      return { r, d, p, amazonActive, gone, mismatch: !!d && !dupe && d.active !== amazonActive, idle: !!d?.active && (!r.last_worked || r.last_worked < cut), noContact: !!d?.active && !d.mobile_number };
    }).sort((x, y) => (y.r.last_worked || '').localeCompare(x.r.last_worked || '') || x.r.name.localeCompare(y.r.name));
  }, [roster, hub]);

  const counts = {
    all: rows.filter(x => !x.gone || x.mismatch).length,
    active: rows.filter(x => x.d?.active && !x.gone).length + rows.filter(x => x.d?.active && x.gone && x.mismatch).length,
    inactive: rows.filter(x => x.d && !x.d.active && !x.gone).length,
    missing: rows.filter(x => !x.d && !x.gone).length,
    onboarding: rows.filter(x => x.r.amazon_status === 'ONBOARDING').length,
    amzActive: rows.filter(x => x.r.amazon_status === 'ACTIVE').length,
    amzInactive: rows.filter(x => x.r.amazon_status === 'INACTIVE').length,
  };
  const hubCode = (d: D | null) => (!d ? 'none' : d.active ? 'a' : d.status === 'offboarded' ? 'o' : 'i');
  const keyOf = (kind: string, r: R, d: D | null) => kind === 'new' ? 'new:' + r.person_id : kind === 'idle' ? 'idle:' + r.person_id + ':' + (r.last_worked || 'none') : kind === 'mismatch' ? 'mismatch:' + r.person_id + ':' + (r.amazon_status || '') + '|' + hubCode(d) : 'nocontact:' + (d?.id || r.person_id);
  const isKind = (kind: string, x: Row) => kind === 'new' ? !x.d && x.amazonActive : kind === 'idle' ? x.idle : kind === 'mismatch' ? x.mismatch : x.noContact;
  const REVIEW_KINDS = ['new', 'idle', 'mismatch', 'nocontact'];
  const pending = (kind: string, x: Row) => isKind(kind, x) && !reviewed.has(keyOf(kind, x.r, x.d));
  const attnRows: [string, string, string, string, number][] = [
    ['new', '👤', 'New Amazon drivers', 'Active on Amazon but not in the hub', rows.filter(x => pending('new', x)).length],
    ['idle', '🗓️', 'No recent activity', "Active drivers who haven't worked in 14 days", rows.filter(x => pending('idle', x)).length],
    ['mismatch', '🔄', 'Status mismatch', 'Amazon and hub statuses differ', rows.filter(x => pending('mismatch', x)).length],
    ['nocontact', '📵', 'Missing contact details', 'Active drivers without a mobile number', rows.filter(x => pending('nocontact', x)).length],
  ];
  const visible = rows.filter(x => {
    const ok = attn ? (attn.startsWith('amz:') ? x.r.amazon_status === attn.slice(4) : attn === 'hubactive' ? !!x.d?.active && (!x.gone || x.mismatch) : attn === 'newall' ? !x.d && x.amazonActive : pending(attn, x))
      : (tab === 'all' && (!x.gone || x.mismatch)) || (tab === 'active' && x.d?.active && (!x.gone || x.mismatch)) || (tab === 'inactive' && x.d && !x.d.active && !x.gone) || (tab === 'missing' && !x.d && !x.gone) || (tab === 'onboarding' && x.r.amazon_status === 'ONBOARDING');
    return ok && (x.r.name + ' ' + (x.d?.driver_name || '')).toLowerCase().includes(search.toLowerCase());
  });
  const synced = roster.map(r => r.updated_at || '').sort().pop();
  const sel = rows.find(x => x.r.person_id === panel) || null;

  function openPanel(id: string) { setPanel(id); setMenu(''); }
  async function markReviewed(keys: string[]) {
    if (!keys.length) return;
    setError('');
    const { error: e } = await db.from('roster_reviews').upsert(keys.map(k => ({ review_key: k, reviewed_at: new Date().toISOString() })), { onConflict: 'review_key' });
    if (e) { setError(e.message + ' (has supabase/17_roster_reviews.sql been run?)'); return; }
    setReviewed(r => new Set([...r, ...keys])); setLastMarked(keys); setMenu('');
  }
  async function undoReview() {
    const { error: e } = await db.from('roster_reviews').delete().in('review_key', lastMarked);
    if (e) { setError(e.message); return; }
    setReviewed(r => { const n = new Set(r); lastMarked.forEach(k => n.delete(k)); return n; }); setLastMarked([]);
  }
  async function dismiss(ids: number[]) {
    const { error: e } = await db.from('amazon_status_changes').update({ acknowledged: true }).in('id', ids);
    if (e) setError(e.message); else setChanges(c => c.filter(x => !ids.includes(x.id)));
  }
  async function addDriver(r: R, active: boolean) {
    setSaving(r.person_id); setError(''); setMenu('');
    let n = phone(r.phone || '');
    if (n && (!valid(n) || hub.some(h => phone(h.mobile_number || '') === n))) n = '';
    const { data, error: e } = await db.from('ops_drivers').insert({ driver_name: tidy(r.name), email: r.email || null, mobile_number: n || null, active, notes: 'Added from Amazon roster ' + new Date().toISOString().slice(0, 10) }).select(BASE_COLS + ',status').single();
    if (e) setError(e.message); else if (data) setHub(h => [...h, data as unknown as D]);
    setSaving('');
  }
  const hubLabel = (d: D) => (d.active ? 'Active' : d.status === 'offboarded' ? 'Offboarded' : 'Inactive');
  const pill = (txt: string, color: string) => <span className="dr-pill"><i style={{ background: color }} />{txt}</span>;

  return <section className="dr">
    <style>{`.dr{min-width:0}.dr .dr-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:12px;margin:0 0 14px}.dr .dr-card{background:#ffffff0a;border:1px solid #ffffff1a;border-radius:12px;padding:10px 14px;height:100px;box-sizing:border-box;display:flex;flex-direction:column;justify-content:space-between}.dr .dr-card-h{display:flex;justify-content:space-between;align-items:baseline;font-size:14px}.dr .dr-card-b{display:flex;gap:6px;align-items:flex-end}.dr .dr-card-b button{flex:1;display:flex;flex-direction:column;align-items:flex-start;gap:0;border:1px solid transparent;background:transparent;color:inherit;border-radius:8px;padding:2px 8px;cursor:pointer;text-align:left}.dr .dr-card-b button:hover{background:#ffffff0d}.dr .dr-card-b button.on{border-color:#94a3b8;background:#ffffff1a}.dr .dr-card-b b{font-size:24px;line-height:1.2}.dr .dr-card-b span{font-size:12px;color:#94a3b8;line-height:1.2}.dr .dr-sub{margin:-4px 0 14px;color:#94a3b8;font-size:13px}.dr .dr-tabs{display:flex;gap:6px;flex-wrap:wrap;padding:12px 16px 0}.dr .dr-tab{border:0;background:transparent;color:#94a3b8;padding:6px 14px;border-radius:999px;cursor:pointer;font-size:13px}.dr .dr-tab.on{background:#ffffff1f;color:#fff}.dr .dr-tools{display:flex;gap:10px;flex-wrap:wrap;align-items:center;padding:12px 16px}.dr input,.dr select,.dr textarea{box-sizing:border-box;padding:8px 12px;border:1px solid #64748b;border-radius:999px;background:transparent;color:inherit;font:inherit}.dr textarea{border-radius:10px;width:100%}.dr select option{color:#e2e8f0;background:#1e293b}.dr button{font:inherit}.dr .dr-btn{cursor:pointer;border:1px solid #64748b;border-radius:7px;padding:5px 12px;background:transparent;color:inherit;font-size:12px}.dr .dr-btn:disabled{opacity:.5;cursor:not-allowed}.dr table th{padding:6px 14px;font-size:12px;text-transform:none;letter-spacing:0}.dr .panel-head h2{text-transform:none;letter-spacing:0}.dr table td{padding:5px 14px;white-space:nowrap;font-size:13px}.dr tr.mm td{background:#f59e0b14}.dr .dr-name{background:none;border:0;color:inherit;font-weight:600;cursor:pointer;padding:0;text-align:left}.dr .dr-name:hover{text-decoration:underline}.dr .sm{color:#94a3b8;font-size:11px}.dr .dr-pill{display:inline-flex;align-items:center;gap:6px;font-size:12px}.dr .dr-pill i{width:8px;height:8px;border-radius:50%;display:inline-block}.dr .dr-dots{background:none;border:0;color:inherit;font-size:18px;cursor:pointer;padding:0 6px;letter-spacing:1px}.dr .dr-menu{position:absolute;right:14px;top:30px;z-index:20;min-width:170px;background:#16233a;border:1px solid #475569;border-radius:10px;padding:4px;box-shadow:0 8px 24px #0008}.dr .dr-menu button{display:block;width:100%;text-align:left;background:none;border:0;color:inherit;padding:8px 10px;border-radius:7px;cursor:pointer;font-size:13px}.dr .dr-menu button:hover{background:#ffffff14}.dr .dr-attn{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:8px;padding:0 16px 12px}.dr .dr-attn button{display:flex;gap:10px;align-items:center;text-align:left;border:1px solid #334155;background:#ffffff08;color:inherit;border-radius:10px;padding:8px 12px;cursor:pointer}.dr .dr-attn button.on{border-color:#f59e0b}.dr .dr-attn b{margin-left:auto;font-size:18px;color:#fbbf24}.dr .dr-attn b.z{color:#64748b}.dr .dr-over{position:fixed;inset:0;z-index:1000;background:#0007;display:flex;justify-content:flex-end}.dr .dr-side{width:min(440px,100%);height:100%;overflow:auto;background:#101a2c;border-left:1px solid #334155;padding:20px}.dr .dr-av{width:52px;height:52px;border-radius:50%;background:#243450;display:grid;place-items:center;font-weight:700;letter-spacing:1px}.dr .dr-kv{display:grid;grid-template-columns:1fr 1fr;gap:14px;padding:14px 0;border-top:1px solid #334155;border-bottom:1px solid #334155;margin:14px 0}.dr .dr-kv small{display:block;color:#94a3b8;font-size:12px}.dr .dr-row{display:flex;justify-content:space-between;align-items:center;width:100%;background:none;border:0;border-bottom:1px solid #1e2a40;color:inherit;padding:11px 2px;cursor:pointer;text-align:left;font-size:14px}.dr .dr-danger{width:100%;margin-top:16px;padding:10px;border:1px solid #b91c1c;color:#f87171;background:transparent;border-radius:8px;cursor:pointer}.dr .dr-ok{width:100%;margin-top:16px;padding:10px;border:1px solid #16a34a;color:#4ade80;background:transparent;border-radius:8px;cursor:pointer}`}</style>
    <p className="dr-sub">Amazon's driver records compared with your hub. Amazon updates never change a driver in the hub; edit drivers in Driver Details.</p>
    <div className="dr-cards">
      {([['Amazon', counts.amzActive + counts.onboarding + counts.amzInactive + ' drivers', '#fbbf24', [['amz:ACTIVE', counts.amzActive, 'Active', '#4ade80'], ['amz:ONBOARDING', counts.onboarding, 'Onboarding', '#60a5fa'], ['amz:INACTIVE', counts.amzInactive, 'Inactive', '#f87171']]], ['RBTL hub', '', '#e2e8f0', [['hubactive', counts.active, 'Active in hub', '#4ade80'], ['newall', rows.filter(x => !x.d && x.amazonActive).length, 'Active on Amazon, not in hub', '#fbbf24']]]] as [string, string, string, [string, number, string, string][]][]).map(([t, sub, c, stats]) => <div key={t} className="dr-card">
        <div className="dr-card-h"><b style={{ color: c }}>{t}</b><span className="sm">{sub}</span></div>
        <div className="dr-card-b">{stats.map(([k, n, l, col]) => <button key={k} className={attn === k ? 'on' : ''} onClick={() => { setAttn(attn === k ? '' : k); setSearch(''); }}><b style={{ color: col }}>{n}</b><span>{l}</span></button>)}</div>
      </div>)}
    </div>
    {error && <p className="error" role="alert">{error}</p>}
    {changes.length > 0 && <section className="panel" style={{ borderColor: '#f59e0b' }}>
      <div className="panel-head"><h2>⚠ Amazon status changes</h2><button className="dr-btn" onClick={() => void dismiss(changes.map(c => c.id))}>Dismiss all</button></div>
      <div style={{ padding: '6px 16px 12px' }}>{changes.map(c => <div key={c.id} style={{ display: 'flex', gap: 10, alignItems: 'center', padding: '5px 0', fontSize: 13 }}>
        <button className="dr-name" onClick={() => { const x = rows.find(y => y.r.person_id === c.person_id); if (x) openPanel(x.r.person_id); }}>{tidy(c.name)}</button>
        <span>{c.old_status ? tidy(c.old_status) + ' → ' : 'New on Amazon: '}<b>{tidy(c.new_status || 'Unknown')}</b></span>
        <span className="sm">{new Date(c.changed_at).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
        <button className="dr-btn" style={{ marginLeft: 'auto' }} onClick={() => void dismiss([c.id])}>Dismiss</button>
      </div>)}</div>
    </section>}
    <section className="panel">
      <div className="panel-head"><h2>Requires attention</h2>{!busy && roster.length > 0 && attnRows.every(a => a[4] === 0) && <span style={{ color: '#4ade80' }}>✓ Up to date</span>}</div>
      {!busy && roster.length > 0 && attnRows.every(a => a[4] === 0)
        ? <p className="sm" style={{ padding: '14px 16px', margin: 0, fontSize: 13 }}>✓ Everything has been reviewed. Amazon and the hub are up to date{reviewed.size ? ' (' + reviewed.size + ' reviewed items)' : ''}. Anything new, or any status that changes, will appear here again for review.</p>
        : <div className="dr-attn" style={{ paddingTop: 12 }}>{attnRows.map(([k, ic, t, sub, n]) => <button key={k} className={attn === k ? 'on' : ''} onClick={() => setAttn(attn === k ? '' : k)}><span>{ic}</span><span><b style={{ all: 'unset', fontWeight: 600 }}>{t}</b><br /><span className="sm">{sub}</span></span><b className={n ? '' : 'z'}>{n}</b></button>)}</div>}
      {lastMarked.length > 0 && <p className="sm" style={{ padding: '0 16px 12px', margin: 0, fontSize: 13 }}>Marked {lastMarked.length} as reviewed. <button className="dr-name" style={{ textDecoration: 'underline' }} onClick={() => void undoReview()}>Undo</button></p>}
    </section>
    <section className="panel"><div className="panel-head"><h2>Drivers</h2><span>{visible.length} shown</span></div>
      <div className="dr-tabs">{([['active', 'Active in hub', counts.active], ['inactive', 'Inactive in hub', counts.inactive], ['missing', 'Not in hub', counts.missing], ['onboarding', 'Onboarding', counts.onboarding], ['all', 'All', counts.all]] as [string, string, number][]).map(([k, l, n]) => <button key={k} className={'dr-tab ' + (!attn && tab === k ? 'on' : '')} onClick={() => { setAttn(''); setTab(k); }}>{l} ({n})</button>)}
        {REVIEW_KINDS.includes(attn) && visible.length > 0 && <button className="dr-btn" onClick={() => void markReviewed(visible.map(x => keyOf(attn, x.r, x.d)))}>✓ Mark all {visible.length} as reviewed</button>}
        {attn && <button className="dr-tab on" onClick={() => setAttn('')}>Showing: {attnRows.find(a => a[0] === attn)?.[2] || ({ newall: 'Active on Amazon, not in hub', 'amz:ACTIVE': 'Active on Amazon', 'amz:ONBOARDING': 'Onboarding on Amazon', 'amz:INACTIVE': 'Inactive on Amazon', hubactive: 'Active in hub' } as Record<string, string>)[attn]} ✕</button>}</div>
      <div className="dr-tools">
        <input aria-label="Search drivers" placeholder="Search drivers…" value={search} onChange={e => setSearch(e.target.value)} style={{ flex: '1 1 240px' }} />
        <button className="dr-btn" disabled={busy} onClick={() => void load()}>Refresh</button>
        <span className="sm">{synced ? 'Amazon list synced ' + new Date(synced).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'Amazon list not loaded yet'}</span>
      </div>
      <div className="table-wrap"><table><thead><tr>{['Driver', 'Amazon status', 'Hub status', 'Last worked', ''].map(h => <th key={h || 'x'}>{h}</th>)}</tr></thead>
        <tbody>{visible.map(({ r, d, p, amazonActive, mismatch }) => <tr key={r.person_id} className={mismatch ? 'mm' : ''}>
          <td><button className="dr-name" onClick={() => openPanel(r.person_id)}>{tidy(r.name)}</button>{d && nameKey(d.driver_name) !== nameKey(r.name) && <div className="sm">Hub: {d.driver_name}</div>}{!d && p && <div className="sm">same phone as {p.driver_name}</div>}</td>
          <td>{pill(amazonActive ? 'Active' : tidy(r.amazon_status || 'Unknown'), amazonActive ? '#4ade80' : r.amazon_status === 'ONBOARDING' ? '#60a5fa' : '#94a3b8')}</td>
          <td>{d ? pill(hubLabel(d), d.active ? '#4ade80' : '#94a3b8') : pill('Not in hub', '#fbbf24')}{mismatch && <span title="Amazon and hub statuses differ" style={{ color: '#fbbf24', marginLeft: 8 }}>⚠</span>}</td>
          <td>{ukDate(r.last_worked)}</td>
          <td style={{ position: 'relative', textAlign: 'right' }}>
            {REVIEW_KINDS.includes(attn) && <button className="dr-btn" style={{ marginRight: 6 }} onClick={() => void markReviewed([keyOf(attn, r, d)])}>✓ Reviewed</button>}
            <button className="dr-dots" aria-label="Driver menu" onClick={() => setMenu(menu === r.person_id ? '' : r.person_id)}>⋯</button>
            {menu === r.person_id && <><div style={{ position: 'fixed', inset: 0, zIndex: 10 }} onClick={() => setMenu('')} /><div className="dr-menu">
              <button onClick={() => openPanel(r.person_id)}>View comparison</button>
              {d ? <button onClick={() => go?.('drivers', d.driver_name)}>Open in Driver Details</button>
                : <><button onClick={() => void addDriver(r, true)}>Add to hub as Active</button><button onClick={() => void addDriver(r, false)}>Add to hub as Inactive</button></>}
            </div></>}
          </td>
        </tr>)}</tbody></table></div>
      {busy && <p className="empty">Loading…</p>}
      {!busy && !visible.length && <p className="empty">{roster.length ? 'No drivers in this view.' : 'The Amazon list is empty. It is filled once a day from your Mac (after the Amazon pull).'}</p>}
    </section>

    {sel && <div className="dr-over" onMouseDown={e => { if (e.target === e.currentTarget) setPanel(''); }}><aside className="dr-side" role="dialog" aria-label="Amazon record">
      <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
        <div className="dr-av">{initials(sel.r.name)}</div>
        <div style={{ flex: 1 }}><b style={{ fontSize: 18 }}>{tidy(sel.r.name)}</b><div className="sm">Amazon record</div></div>
        <button className="dr-dots" aria-label="Close" onClick={() => setPanel('')}>✕</button>
      </div>
      <div className="dr-kv">
        <div><small>Amazon status</small>{tidy(sel.r.amazon_status || 'Unknown')}</div>
        <div><small>Hub status</small>{sel.d ? hubLabel(sel.d) : 'Not in hub'}</div>
        <div><small>Days reserved (4 weeks)</small><b style={{ fontSize: 20 }}>{sel.r.reserved_days ?? 0}</b></div>
        <div><small>Last worked</small>{ukDate(sel.r.last_worked)}</div>
        {sel.r.reason_code && <div style={{ gridColumn: '1 / -1' }}><small>Amazon reason</small>{tidy(sel.r.reason_code.replace(/_/g, ' '))}</div>}
        {sel.d && <div style={{ gridColumn: '1 / -1' }}><small>Name in hub</small>{sel.d.driver_name}</div>}
      </div>
      {sel.mismatch && <p style={{ color: '#fbbf24', fontSize: 13 }}>⚠ Amazon and the hub disagree about this driver. Change the hub status in Driver Details if the hub is out of date.</p>}
      {sel.d ? <button className="dr-btn" onClick={() => go?.('drivers', sel.d!.driver_name)}>Open in Driver Details</button>
        : <div style={{ display: 'flex', gap: 8 }}><button className="dr-btn" disabled={saving === sel.r.person_id} onClick={() => void addDriver(sel.r, true)}>Add to hub as Active</button><button className="dr-btn" disabled={saving === sel.r.person_id} onClick={() => void addDriver(sel.r, false)}>Add to hub as Inactive</button></div>}
      <p className="sm" style={{ marginTop: 16 }}>This page only compares Amazon's records with the hub. Edit contact details, status and notes in Driver Details.</p>
    </aside></div>}
  </section>;
}
