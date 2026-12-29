'use client';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULTS, bandOf, KEYS, META, mergeSettings, parsePaste, problems, score, type Key, type Raw, type Settings } from '../lib/scorecard';

type Row = Raw & { year: number; week: number };
type Hub = { driver_name: string; nickname: string | null; transporter_id: string | null };
// Drivers with fewer deliveries than this in the week get a small "low volume" note (they still rank by score).
const LOW_VOLUME = 100;
const BAND: Record<string, string> = { 'Fantastic Plus': '#34d399', Fantastic: '#2dd4bf', Great: '#60a5fa', Fair: '#fbbf24', Poor: '#f87171' };
const SHORT: Record<string, string> = { 'Fantastic Plus': 'F+', Fantastic: 'F', Great: 'G', Fair: 'Fair', Poor: 'Poor' };
const box: React.CSSProperties = { background: '#ffffff0d', border: '1px solid #ffffff14', borderRadius: 12 };
const inp: React.CSSProperties = { background: '#0b1220', border: '1px solid #ffffff24', color: '#e2e8f0', borderRadius: 8, padding: '6px 8px', fontSize: 13, width: 86 };
const btn = (on = false, danger = false): React.CSSProperties => ({ border: '1px solid ' + (danger ? '#f8717166' : '#ffffff24'), background: on ? '#ffffff1f' : 'transparent', color: danger ? '#fca5a5' : on ? '#fff' : '#cbd5e1', padding: '7px 13px', borderRadius: 8, cursor: 'pointer', fontSize: 13 });
const th: React.CSSProperties = { textAlign: 'left', padding: '10px 12px', fontSize: 12, color: '#94a3b8', fontWeight: 600, whiteSpace: 'nowrap' };
const td: React.CSSProperties = { padding: '8px 12px', fontSize: 13, color: '#e2e8f0', whiteSpace: 'nowrap' };
const pill = (band: string) => <span style={{ background: (BAND[band] || '#94a3b8') + '26', color: BAND[band] || '#94a3b8', border: '1px solid ' + (BAND[band] || '#94a3b8') + '55', borderRadius: 999, padding: '2px 9px', fontSize: 12 }}>{band}</span>;
const fmt = (n: number | null, d = 0) => (n === null ? '–' : n.toLocaleString('en-GB', { minimumFractionDigits: d, maximumFractionDigits: d }));
const isoWeek = (d: Date) => { const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); const n = t.getUTCDay() || 7; t.setUTCDate(t.getUTCDate() + 4 - n); const y0 = new Date(Date.UTC(t.getUTCFullYear(), 0, 1)); return { year: t.getUTCFullYear(), week: Math.ceil(((+t - +y0) / 86400000 + 1) / 7) }; };

export default function Scorecard({ db }: { db: SupabaseClient }) {
  const [view, setView] = useState<'week' | 'trend' | 'levels'>('week');
  const [rows, setRows] = useState<Row[]>([]);
  const [hub, setHub] = useState<Hub[]>([]);
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const [draft, setDraft] = useState<Settings>(DEFAULTS);
  const [sel, setSel] = useState('');
  const [open, setOpen] = useState('');
  const [showOld, setShowOld] = useState(false);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [add, setAdd] = useState(false);
  const [paste, setPaste] = useState('');
  const [wk, setWk] = useState(() => isoWeek(new Date(Date.now() - 7 * 86400000)));

  const load = useCallback(async () => {
    setBusy(true);
    const all: Row[] = [];
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from('scorecard_results').select('*').order('year').order('week').range(from, from + 999);
      if (error) { setMsg(/relation|does not exist|scorecard_results/i.test(error.message) ? 'Run supabase/19_scorecard.sql in the Supabase SQL editor first.' : error.message); setBusy(false); return; }
      all.push(...((data || []) as unknown as Row[]));
      if (!data || data.length < 1000) break;
    }
    const n = (v: unknown) => (v === null || v === undefined ? null : +(v as number));
    setRows(all.map(r => ({ ...r, delivered: +r.delivered, dcr: n(r.dcr), dsc_dpmo: n(r.dsc_dpmo), lor_dpmo: n(r.lor_dpmo), pod: n(r.pod), cc: n(r.cc), ce: +r.ce, cdf_dpmo: n(r.cdf_dpmo), psb: +r.psb })));
    const hs: Hub[] = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await db.from('ops_drivers').select('driver_name,nickname,transporter_id').range(from, from + 999);
      hs.push(...((data || []) as unknown as Hub[]));
      if (!data || data.length < 1000) break;
    }
    setHub(hs);
    const { data: st } = await db.from('scorecard_settings').select('settings').eq('id', 1).maybeSingle();
    const m = mergeSettings((st?.settings as Partial<Settings>) || null);
    setSettings(m); setDraft(m);
    setBusy(false);
  }, [db]);
  useEffect(() => { load(); }, [load]);

  const weeks = useMemo(() => [...new Set(rows.map(r => r.year * 100 + r.week))].sort((a, b) => b - a), [rows]);
  useEffect(() => { if (!sel && weeks.length) setSel(String(weeks[0])); }, [weeks, sel]);
  const byTid = useMemo(() => { const m = new Map<string, Hub>(); for (const h of hub) if (h.transporter_id) m.set(h.transporter_id.trim().toLowerCase(), h); return m; }, [hub]);
  const nameOf = (tid: string) => byTid.get(tid.toLowerCase())?.driver_name || tid;
  const scored = useMemo(() => rows.map(r => ({ r, s: score(r, settings) })), [rows, settings]);
  const cur = useMemo(() => scored.filter(x => String(x.r.year * 100 + x.r.week) === sel).sort((a, b) => b.s.total - a.s.total), [scored, sel]);
  const counts = useMemo(() => { const c: Record<string, number> = {}; for (const x of cur) c[x.s.band] = (c[x.s.band] || 0) + 1; return c; }, [cur]);

  const summary = useMemo(() => {
    if (!cur.length) return null;
    const avg = cur.reduce((a, x) => a + x.s.total, 0) / cur.length;
    const focus = KEYS.map(k => { const v = cur.map(x => x.s.parts[k]).filter((p): p is number => p !== null); return { k, avg: v.length ? v.reduce((a, b) => a + b, 0) / v.length : 100, weak: v.filter(p => p < 75).length }; }).sort((a, b) => a.avg - b.avg).slice(0, 2);
    return { avg, focus };
  }, [cur]);
  const initials = (n: string) => n.split(/\s+/).filter(Boolean).filter((_, i, a) => i === 0 || i === a.length - 1).map(w => w[0]?.toUpperCase()).join('');

  async function save() {
    const rowsIn = parsePaste(paste);
    if (!rowsIn.length) { setMsg('Nothing readable in the pasted text. Each driver line must start with (or contain) the Transporter ID.'); return; }
    setBusy(true);
    const { error } = await db.from('scorecard_results').upsert(rowsIn.map(r => ({ ...r, year: wk.year, week: wk.week, updated_at: new Date().toISOString() })), { onConflict: 'year,week,transporter_id' });
    if (error) setMsg(error.message); else { setMsg('Saved ' + rowsIn.length + ' drivers for week ' + wk.week + ', ' + wk.year + '.'); setPaste(''); setAdd(false); setSel(String(wk.year * 100 + wk.week)); await load(); }
    setBusy(false);
  }
  async function upload(file: File) {
    setBusy(true); setMsg('');
    try {
      if (/\.pdf$/i.test(file.name)) {
        const fd = new FormData(); fd.append('file', file);
        const res = await fetch('/api/scorecard-pdf', { method: 'POST', body: fd });
        const j = await res.json().catch(() => ({}));
        if (!res.ok || !j.success) { setMsg('Could not read that PDF: ' + (j.error || res.status)); setBusy(false); return; }
        const n = parsePaste(j.table).length;
        if (!n) { setMsg('That PDF has no driver table I can read. It should be Amazon\'s weekly DSP scorecard.'); setBusy(false); return; }
        setPaste(j.table);
        if (j.week && j.year) setWk({ week: j.week, year: j.year });
        setMsg(n + ' drivers read from ' + file.name + (j.week ? ' (week ' + j.week + ', ' + j.year + ')' : '') + '. Check the week and year, then press Save week.');
        setBusy(false); return;
      }
      const XLSX = await import('xlsx');
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      let best = '';
      for (const name of wb.SheetNames) {
        const rowsIn = XLSX.utils.sheet_to_json<string[]>(wb.Sheets[name], { header: 1, raw: false, defval: '' });
        const text = rowsIn.map(r => r.join('\t')).join('\n');
        if (parsePaste(text).length > parsePaste(best).length) best = text;
      }
      const n = parsePaste(best).length;
      if (!n) { setMsg('I could not find any drivers in that file. It needs a Transporter ID column and the scorecard columns (a CSV or Excel file). If it is a PDF, open it and copy the table instead.'); }
      else { setPaste(best); const m = /(?:week|wk)[\s_-]*(\d{1,2})/i.exec(file.name); if (m && +m[1] >= 1 && +m[1] <= 53) setWk(w => ({ ...w, week: +m[1] })); setMsg(n + ' drivers read from ' + file.name + '. Check the week and year, then press Save week.'); }
    } catch (e) { setMsg('Could not read that file: ' + (e instanceof Error ? e.message : String(e))); }
    setBusy(false);
  }
  async function delWeek() {
    if (!sel || !confirm('Delete every driver row for week ' + (+sel % 100) + ' of ' + Math.floor(+sel / 100) + '? This cannot be undone.')) return;
    const { error } = await db.from('scorecard_results').delete().eq('year', Math.floor(+sel / 100)).eq('week', +sel % 100);
    if (error) setMsg(error.message); else { setSel(''); setMsg('Week deleted.'); await load(); }
  }
  const issues = problems(draft);
  const changed = JSON.stringify(draft) !== JSON.stringify(settings);
  async function saveLevels() {
    if (issues.length) return;
    setBusy(true);
    const { error } = await db.from('scorecard_settings').upsert({ id: 1, settings: draft, updated_at: new Date().toISOString() });
    if (error) setMsg(/relation|does not exist/i.test(error.message) ? 'Run supabase/19_scorecard.sql in the Supabase SQL editor first.' : error.message); else { setSettings(draft); setMsg('Saved. Every week has been recalculated with the new levels.'); }
    setBusy(false);
  }
  const num = (v: string) => (v.trim() === '' ? NaN : Number(v));
  const setT = (k: Exclude<Key, 'ce'>, which: 'thresholds' | 'nvalues', i: number, v: string) => setDraft(d => { const c = JSON.parse(JSON.stringify(d)) as Settings; c[which][k][i] = num(v); return c; });

  const tab = (k: typeof view, label: string) => <button key={k} onClick={() => setView(k)} style={{ border: 0, background: view === k ? '#ffffff1f' : 'transparent', color: view === k ? '#fff' : '#94a3b8', padding: '8px 14px', borderRadius: 9, cursor: 'pointer', fontSize: 14 }}>{label}</button>;
  const wkLabel = (v: number) => 'Week ' + (v % 100) + ' · ' + Math.floor(v / 100);

  // ---- weekly trend (last 12 weeks)
  const trend = useMemo(() => {
    const last = weeks.slice(0, 12).reverse();
    const ids = [...new Set(scored.filter(x => last.includes(x.r.year * 100 + x.r.week)).map(x => x.r.transporter_id))];
    const grid = ids.map(id => ({ id, cells: last.map(w => scored.find(x => x.r.transporter_id === id && x.r.year * 100 + x.r.week === w)?.s || null) })).sort((a, b) => nameOf(a.id).localeCompare(nameOf(b.id)));
    return { last, grid };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scored, weeks, byTid]);

  return <section>
    <div style={{ display: 'flex', gap: 6, margin: '0 0 14px', alignItems: 'center', flexWrap: 'wrap' }}>
      {tab('week', 'Weekly scorecard')}{tab('trend', 'Trend')}{tab('levels', 'Thresholds & weights')}
      <span style={{ flex: 1 }} />
      {busy && <span style={{ color: '#94a3b8', fontSize: 13 }}>Working…</span>}
    </div>
    {msg && <div style={{ ...box, padding: '10px 14px', marginBottom: 12, color: '#e2e8f0', fontSize: 14, display: 'flex', justifyContent: 'space-between' }}><span>{msg}</span><button onClick={() => setMsg('')} style={{ ...btn(), padding: '2px 10px' }}>OK</button></div>}

    {view === 'week' && <>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
        <select value={sel} onChange={e => setSel(e.target.value)} style={{ ...inp, width: 170 }}>
          {!weeks.length && <option value="">No weeks yet</option>}
          {weeks.map(w => <option key={w} value={w}>{wkLabel(w)}</option>)}
        </select>
        {Object.keys(BAND).map(b => counts[b] ? <span key={b} style={{ fontSize: 13, color: '#cbd5e1', display: 'inline-flex', alignItems: 'center', gap: 6 }}><span style={{ width: 8, height: 8, borderRadius: 99, background: BAND[b] }} />{b} <b style={{ color: '#fff' }}>{counts[b]}</b></span> : null)}
        <span style={{ flex: 1 }} />
        <label style={{ fontSize: 13, color: '#94a3b8', display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={showOld} onChange={e => setShowOld(e.target.checked)} />Also show the old sheet score</label>
        <button style={btn(add)} onClick={() => setAdd(!add)}>+ Add a week</button>
        {sel && <button style={btn(false, true)} onClick={delWeek}>Delete week</button>}
      </div>
      {add && <div style={{ ...box, padding: 14, marginBottom: 14 }}>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10, color: '#cbd5e1', fontSize: 13 }}>
          Week <input type="number" value={wk.week} onChange={e => setWk({ ...wk, week: +e.target.value })} style={{ ...inp, width: 70 }} /> Year <input type="number" value={wk.year} onChange={e => setWk({ ...wk, year: +e.target.value })} style={{ ...inp, width: 80 }} />
          <input id="sc-file" type="file" accept=".pdf,.csv,.tsv,.txt,.xlsx,.xls" style={{ display: 'none' }} onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void upload(f); }} />
          <button style={btn(true)} disabled={busy} onClick={() => document.getElementById('sc-file')?.click()}>Upload file</button>
          <span style={{ color: '#94a3b8' }}>Amazon's weekly scorecard PDF, or a CSV or Excel file. Or paste the rows below: Transporter ID, Delivered, DCR, DSC DPMO, LOR DPMO, POD, CC, CE, CDF DPMO, PSB (a header line is fine).</span>
        </div>
        <textarea value={paste} onChange={e => setPaste(e.target.value)} rows={6} placeholder="Paste here…" style={{ ...inp, width: '100%', fontFamily: 'ui-monospace, monospace', boxSizing: 'border-box' }} />
        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 10 }}>
          <button style={btn(true)} onClick={save} disabled={busy || !paste.trim()}>Save week</button>
          <span style={{ color: '#94a3b8', fontSize: 13 }}>{paste.trim() ? parsePaste(paste).length + ' drivers found' : 'Saving a week that already exists replaces it.'}</span>
        </div>
      </div>}
      <style>{`.sc-row{transition:background .12s}.sc-row:hover{background:#ffffff0b}`}</style>
      {summary && <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', gap: 12, marginBottom: 14 }}>
        <div style={{ ...box, padding: '14px 16px' }}>
          <div style={{ fontSize: 12, color: '#94a3b8' }}>Average score</div>
          <div style={{ fontSize: 30, fontWeight: 700, color: '#fff', lineHeight: 1.2 }}>{fmt(summary.avg, 1)}</div>
          <div style={{ fontSize: 12, color: '#94a3b8' }}>{cur.length} drivers · {bandOf(summary.avg, settings.bands)}</div>
        </div>
        <div style={{ ...box, padding: '14px 16px', gridColumn: 'span 2', minWidth: 0 }}>
          <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 10 }}>Rank mix</div>
          <div style={{ display: 'flex', height: 12, borderRadius: 99, overflow: 'hidden', background: '#ffffff14' }}>
            {Object.keys(BAND).map(b => counts[b] ? <div key={b} title={b + ' ' + counts[b]} style={{ width: (100 * counts[b] / cur.length) + '%', background: BAND[b] }} /> : null)}
          </div>
          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', marginTop: 10 }}>
            {Object.keys(BAND).map(b => counts[b] ? <span key={b} style={{ fontSize: 13, color: '#cbd5e1', display: 'inline-flex', alignItems: 'center', gap: 6 }}><span style={{ width: 8, height: 8, borderRadius: 99, background: BAND[b] }} />{b} <b style={{ color: '#fff' }}>{counts[b]}</b></span> : null)}
          </div>
        </div>
        <div style={{ ...box, padding: '14px 16px' }}>
          <div style={{ fontSize: 12, color: '#94a3b8', marginBottom: 6 }}>Focus areas</div>
          {summary.focus.map(f => <div key={f.k} style={{ fontSize: 13, color: '#e2e8f0', display: 'flex', justifyContent: 'space-between', gap: 10, padding: '2px 0' }}><span>{META[f.k].label.replace(/ \(DPMO\)/, '')}</span><span style={{ color: '#f87171' }}>{f.weak} weak</span></div>)}
        </div>
      </div>}
      <div style={{ ...box, overflowX: 'auto' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr style={{ background: '#ffffff0a' }}>
            <th style={{ ...th, width: 36 }}>#</th><th style={th}>Driver</th><th style={th}>Rank</th><th style={{ ...th, minWidth: 120 }}>Score</th>{showOld && <th style={th}>Old sheet</th>}<th style={{ ...th, textAlign: 'right' }}>Delivered</th>
            {KEYS.map(k => <th key={k} style={{ ...th, textAlign: 'right' }} title={META[k].label}>{META[k].short}{META[k].unit === '%' ? ' %' : ''}</th>)}
          </tr></thead>
          <tbody>
            {cur.map((x, i) => {
              const low = x.r.delivered < LOW_VOLUME;
              const place = String(i + 1);
              const colour = BAND[x.s.band] || '#94a3b8';
              const cell = (k: Key, text: string) => { const p = x.s.parts[k]; const c = p === null ? '#64748b' : p >= 90 ? '#cbd5e1' : p >= 75 ? '#fbbf24' : '#f87171'; return <td key={k} style={{ ...td, textAlign: 'right' }}><span style={{ color: c, background: p !== null && p < 90 ? c + '1c' : 'transparent', borderRadius: 6, padding: '2px 7px', fontVariantNumeric: 'tabular-nums' }}>{text}</span></td>; };
              return <Fragment key={x.r.transporter_id}>
                <tr className="sc-row" onClick={() => setOpen(open === x.r.transporter_id ? '' : x.r.transporter_id)} style={{ borderTop: '1px solid #ffffff0d', cursor: 'pointer' }}>
                  <td style={{ ...td, color: i < 3 ? colour : '#64748b', fontWeight: i < 3 ? 700 : 400 }}>{place}</td>
                  <td style={{ ...td, fontWeight: 500 }}><span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}><span style={{ width: 28, height: 28, borderRadius: 99, border: '1.5px solid ' + colour + '99', background: colour + '1a', color: colour, fontSize: 11, fontWeight: 700, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>{initials(nameOf(x.r.transporter_id))}</span><span>{nameOf(x.r.transporter_id)}{!byTid.has(x.r.transporter_id.toLowerCase()) && <span style={{ color: '#fbbf24', fontSize: 12, fontWeight: 400 }}> · not in hub</span>}{low && <span style={{ color: '#94a3b8', fontSize: 12, fontWeight: 400 }}> · low volume</span>}</span></span></td>
                  <td style={td}><span style={{ color: colour, display: 'inline-flex', alignItems: 'center', gap: 7 }}><span style={{ width: 8, height: 8, borderRadius: 99, background: colour }} />{x.s.band}</span></td>
                  <td style={td}><div style={{ display: 'flex', alignItems: 'center', gap: 10 }}><b style={{ minWidth: 46, fontVariantNumeric: 'tabular-nums' }}>{fmt(x.s.total, 2)}</b><div style={{ flex: 1, height: 4, background: '#ffffff14', borderRadius: 99, minWidth: 50 }}><div style={{ width: Math.max(0, Math.min(100, x.s.total)) + '%', height: '100%', background: colour, borderRadius: 99 }} /></div></div></td>
                  {showOld && <td style={{ ...td, color: Math.abs(x.s.oldTotal - x.s.total) >= 0.005 ? '#fbbf24' : '#64748b' }}>{fmt(x.s.oldTotal, 2)} {x.s.oldBand !== x.s.band && <span style={{ fontSize: 12 }}>({x.s.oldBand})</span>}</td>}
                  <td style={{ ...td, textAlign: 'right', color: '#94a3b8' }}>{fmt(x.r.delivered)}</td>
                  {cell('dcr', fmt(x.r.dcr, 2))}{cell('dsc', fmt(x.r.dsc_dpmo))}{cell('pod', fmt(x.r.pod, 2))}{cell('cc', fmt(x.r.cc, 2))}{cell('ce', fmt(x.r.ce))}{cell('cdf', fmt(x.r.cdf_dpmo))}{cell('lor', fmt(x.r.lor_dpmo))}{cell('psb', fmt(x.r.psb))}
                </tr>
                {open === x.r.transporter_id && <tr style={{ background: '#ffffff08' }}><td />
                  <td colSpan={showOld ? 13 : 12} style={{ ...td, padding: '10px 10px 14px' }}>
                    <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap' }}>
                      {KEYS.map(k => <div key={k} title={META[k].label}><div style={{ fontSize: 12, color: '#94a3b8' }}>{META[k].short} · {Math.round(settings.weights[k] * 100)}%</div><div>{x.s.parts[k] === null ? <span style={{ color: '#94a3b8' }}>no data (left out)</span> : <>{fmt(x.s.parts[k], 1)} <span style={{ color: '#94a3b8', fontSize: 12 }}>→ {fmt((x.s.parts[k] as number) * settings.weights[k], 2)} pts</span></>}</div></div>)}
                    </div>
                  </td></tr>}
              </Fragment>;
            })}
            {!cur.length && <tr><td colSpan={13} style={{ ...td, color: '#94a3b8', padding: 24 }}>{weeks.length ? 'Pick a week above.' : 'No scorecards yet. Use “+ Add a week” and upload the scorecard.'}</td></tr>}
          </tbody>
        </table>
      </div>
    </>}

    {view === 'trend' && <div style={{ ...box, overflowX: 'auto' }}>
      <table style={{ width: '100%', borderCollapse: 'collapse' }}>
        <thead><tr style={{ background: '#ffffff0a' }}><th style={th}>Driver</th>{trend.last.map(w => <th key={w} style={th}>Wk {w % 100}</th>)}</tr></thead>
        <tbody>
          {trend.grid.map(g => <tr key={g.id} style={{ borderTop: '1px solid #ffffff10' }}>
            <td style={td}>{nameOf(g.id)}</td>
            {g.cells.map((c, i) => <td key={i} style={td} title={c ? c.band + ' · ' + fmt(c.total, 2) : ''}>{c ? <span style={{ color: BAND[c.band], fontWeight: 600 }}>{SHORT[c.band]} <span style={{ color: '#94a3b8', fontWeight: 400, fontSize: 12 }}>{fmt(c.total, 0)}</span></span> : <span style={{ color: '#475569' }}>–</span>}</td>)}
          </tr>)}
          {!trend.grid.length && <tr><td style={{ ...td, color: '#94a3b8', padding: 24 }}>No weeks yet.</td></tr>}
        </tbody>
      </table>
    </div>}

    {view === 'levels' && <div>
      <p style={{ color: '#94a3b8', fontSize: 13, margin: '0 0 12px', maxWidth: 760 }}>Each measure has four levels. A driver at level 1 or better scores the level 1 score; between two levels the score is worked out on a straight line; worse than level 4 scores 0. Saving recalculates every week.</p>
      <div style={{ ...box, overflowX: 'auto', marginBottom: 14 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr style={{ background: '#ffffff0a' }}><th style={th}>Measure</th><th style={th}>Weight %</th>{[1, 2, 3, 4].map(i => <th key={'t' + i} style={th}>Level {i}</th>)}{[1, 2, 3, 4].map(i => <th key={'n' + i} style={th}>Score {i}</th>)}</tr></thead>
          <tbody>
            {KEYS.map(k => <tr key={k} style={{ borderTop: '1px solid #ffffff10' }}>
              <td style={td}>{META[k].label}<div style={{ fontSize: 12, color: '#94a3b8' }}>{k === 'ce' ? 'any escalation scores 0' : META[k].higher ? 'higher is better (%)' : 'lower is better'}</div></td>
              <td style={td}><input style={{ ...inp, width: 64 }} value={Number.isFinite(draft.weights[k]) ? +(draft.weights[k] * 100).toFixed(2) : ''} onChange={e => setDraft(d => ({ ...d, weights: { ...d.weights, [k]: num(e.target.value) / 100 } }))} /></td>
              {k === 'ce'
                ? <><td style={td} colSpan={4}>Scores 0 when escalations are <input style={{ ...inp, width: 56 }} value={draft.ceZeroAt} onChange={e => setDraft(d => ({ ...d, ceZeroAt: num(e.target.value) }))} /> or more, otherwise 100</td><td colSpan={4} /></>
                : <>{[0, 1, 2, 3].map(i => <td key={'t' + i} style={td}><input style={inp} value={Number.isFinite(draft.thresholds[k][i]) ? draft.thresholds[k][i] : ''} onChange={e => setT(k, 'thresholds', i, e.target.value)} /></td>)}
                  {[0, 1, 2, 3].map(i => <td key={'n' + i} style={td}><input style={{ ...inp, width: 64 }} value={Number.isFinite(draft.nvalues[k][i]) ? draft.nvalues[k][i] : ''} onChange={e => setT(k, 'nvalues', i, e.target.value)} /></td>)}</>}
            </tr>)}
          </tbody>
        </table>
      </div>
      <div style={{ ...box, padding: 14, marginBottom: 14, display: 'flex', gap: 16, flexWrap: 'wrap', alignItems: 'center', color: '#cbd5e1', fontSize: 13 }}>
        <b style={{ color: '#fff' }}>Rank bands (total score at least)</b>
        {([['fantasticPlus', 'Fantastic Plus'], ['fantastic', 'Fantastic'], ['great', 'Great'], ['fair', 'Fair']] as const).map(([k, l]) => <label key={k} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>{pill(l)}<input style={{ ...inp, width: 64 }} value={Number.isFinite(draft.bands[k]) ? draft.bands[k] : ''} onChange={e => setDraft(d => ({ ...d, bands: { ...d.bands, [k]: num(e.target.value) } }))} /></label>)}
        <span style={{ color: '#94a3b8' }}>Below Fair is Poor. Weights total {(KEYS.reduce((a, k) => a + (Number(draft.weights[k]) || 0), 0) * 100).toFixed(1)}%.</span>
      </div>
      {issues.length > 0 && <div style={{ ...box, padding: '10px 14px', marginBottom: 12, borderColor: '#f8717155', color: '#fca5a5', fontSize: 13 }}>{issues.map(p => <div key={p}>{p}</div>)}</div>}
      <div style={{ display: 'flex', gap: 10 }}>
        <button style={btn(true)} disabled={busy || !!issues.length || !changed} onClick={saveLevels}>Save changes</button>
        <button style={btn()} disabled={!changed} onClick={() => setDraft(settings)}>Undo edits</button>
        <button style={btn()} onClick={() => setDraft(JSON.parse(JSON.stringify(DEFAULTS)))}>Reset to the sheet&apos;s values</button>
      </div>
    </div>}
  </section>;
}
