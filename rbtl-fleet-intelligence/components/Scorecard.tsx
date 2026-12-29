'use client';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DEFAULTS, KEYS, META, mergeSettings, parsePaste, problems, score, type Key, type Raw, type Settings } from '../lib/scorecard';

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
const td: React.CSSProperties = { padding: '4px 12px', fontSize: 13, color: '#e2e8f0', whiteSpace: 'nowrap' };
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
  const [q, setQ] = useState('');
  const [rankF, setRankF] = useState('');
  const [hideLow, setHideLow] = useState(false);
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

  const shown = useMemo(() => cur.map((x, i) => ({ x, place: i + 1 })).filter(({ x }) => (!rankF || x.s.band === rankF) && (!hideLow || x.r.delivered >= LOW_VOLUME) && (!q.trim() || nameOf(x.r.transporter_id).toLowerCase().includes(q.trim().toLowerCase()))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cur, rankF, hideLow, q, byTid]);
  function download() {
    const head = ['Place', 'Driver', 'Transporter ID', 'Rank', 'Score', 'Delivered', ...KEYS.map(k => META[k].short)];
    const body = shown.map(({ x, place }) => [place, nameOf(x.r.transporter_id), x.r.transporter_id, x.s.band, x.s.total.toFixed(2), x.r.delivered, ...KEYS.map(k => { const v = (x.r as unknown as Record<string, number | null>)[META[k].col]; return v === null ? '' : v; })]);
    const csv = [head, ...body].map(r => r.map(c => '"' + String(c).replace(/"/g, '""') + '"').join(',')).join('\n');
    const el = document.createElement('a');
    el.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    el.download = 'scorecard-week-' + (+sel % 100) + '-' + Math.floor(+sel / 100) + '.csv';
    el.click(); URL.revokeObjectURL(el.href);
  }

  async function copyImage() {
    const S = 2, PAD = 24, RH = 40, HH = 36, TOP = 70;
    const cols: { h: string; w: number; right: boolean }[] = [{ h: '#', w: 40, right: false }, { h: 'Driver', w: 250, right: false }, { h: 'Rank', w: 130, right: false }, { h: 'Score', w: 80, right: true }, { h: 'Delivered', w: 90, right: true }, ...KEYS.map(k => ({ h: k === 'lor' ? 'LoR' : META[k].short, w: 70, right: true }))];
    const W = cols.reduce((a, c) => a + c.w, 0) + PAD * 2, H = TOP + HH + shown.length * RH + PAD;
    const cv = document.createElement('canvas'); cv.width = W * S; cv.height = H * S;
    const g = cv.getContext('2d'); if (!g) { setMsg('Could not make the image in this browser.'); return; }
    g.scale(S, S);
    const F = 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif';
    g.fillStyle = '#111a2e'; g.fillRect(0, 0, W, H);
    g.textBaseline = 'middle';
    g.fillStyle = '#f1f5f9'; g.font = '600 20px ' + F; g.textAlign = 'left'; g.fillText('Driver Scorecard', PAD, 28);
    g.fillStyle = '#94a3b8'; g.font = '13px ' + F; g.fillText('Week ' + (+sel % 100) + ' · ' + Math.floor(+sel / 100) + (rankF ? ' · ' + rankF : ''), PAD, 52);
    const colX = (i: number) => PAD + cols.slice(0, i).reduce((a, c) => a + c.w, 0);
    const put = (t: string, i: number, y: number) => { const c = cols[i]; g.textAlign = c.right ? 'right' : 'left'; g.fillText(t, c.right ? colX(i) + c.w - 12 : colX(i) + 12, y); };
    g.font = '600 12px ' + F; g.fillStyle = '#94a3b8';
    cols.forEach((c, i) => put(c.h, i, TOP + HH / 2));
    g.fillStyle = '#ffffff14'; g.fillRect(PAD, TOP + HH - 1, W - PAD * 2, 1);
    shown.forEach(({ x, place }, r) => {
      const y = TOP + HH + r * RH, mid = y + RH / 2, colour = BAND[x.s.band] || '#94a3b8';
      g.fillStyle = '#ffffff0a'; g.fillRect(PAD, y + RH - 1, W - PAD * 2, 1);
      g.font = '13px ' + F; g.fillStyle = '#64748b'; put(String(place), 0, mid);
      let nm = nameOf(x.r.transporter_id); while (nm.length > 3 && g.measureText(nm).width > cols[1].w - 16) nm = nm.slice(0, -2) + '…';
      if (x.r.delivered < LOW_VOLUME) { g.fillStyle = '#e2e8f0'; put(nm, 1, mid - 6); g.font = '11px ' + F; g.fillStyle = '#64748b'; put('Low volume', 1, mid + 8); g.font = '13px ' + F; } else { g.fillStyle = '#e2e8f0'; put(nm, 1, mid); }
      g.font = '600 13px ' + F; g.fillStyle = colour; put(x.s.band, 2, mid);
      g.font = '700 13px ' + F; put(fmt(x.s.total, 2), 3, mid);
      g.font = '13px ' + F; g.fillStyle = '#e2e8f0'; put(fmt(x.r.delivered), 4, mid);
      KEYS.forEach((k, j) => {
        const v = (x.r as unknown as Record<string, number | null>)[META[k].col]; const pt = x.s.parts[k];
        g.fillStyle = v === null ? '#64748b' : pt !== null && pt < 75 ? '#f87171' : pt !== null && pt < 90 ? '#fbbf24' : v === 0 ? '#64748b' : '#e2e8f0';
        put(v === null ? '—' : fmt(v, k === 'dcr' || k === 'pod' || k === 'cc' ? 2 : 0), 5 + j, mid);
      });
    });
    const blob: Blob | null = await new Promise(res => cv.toBlob(res, 'image/png'));
    if (!blob) { setMsg('Could not make the image.'); return; }
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setMsg('Image copied. Paste it where you need it.');
    } catch {
      const el = document.createElement('a'); el.href = URL.createObjectURL(blob); el.download = 'scorecard-week-' + (+sel % 100) + '.png'; el.click(); URL.revokeObjectURL(el.href);
      setMsg('Your browser would not copy the image, so it has been downloaded instead.');
    }
  }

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
      <style>{`.sc-row:hover{background:#ffffff08}.sc-wrap thead th{position:sticky;top:0;z-index:1;background:#111a2e}`}</style>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(130px,1fr))', gap: 10, marginBottom: 10 }}>
        {Object.keys(BAND).map(b => <button key={b} onClick={() => setRankF(rankF === b ? '' : b)} style={{ textAlign: 'left', cursor: 'pointer', background: rankF === b ? BAND[b] + '1f' : '#172036', border: '1px solid ' + (rankF === b ? BAND[b] + '88' : '#ffffff10'), borderRadius: 10, padding: '10px 12px' }}>
          <div style={{ fontSize: 22, fontWeight: 700, color: counts[b] ? BAND[b] : '#475569', lineHeight: 1.1 }}>{counts[b] || 0}</div>
          <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 3 }}>{b}</div>
        </button>)}
      </div>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search driver…" style={{ ...inp, width: 240, padding: '7px 10px' }} />
        <select value={rankF} onChange={e => setRankF(e.target.value)} style={{ ...inp, width: 140, padding: '7px 8px' }}>
          <option value="">All ranks</option>
          {Object.keys(BAND).map(b => <option key={b} value={b}>{b}</option>)}
        </select>
        <button style={btn(hideLow)} onClick={() => setHideLow(!hideLow)}>Hide low volume</button>
        <button style={btn()} onClick={() => void copyImage()} disabled={!shown.length} title="Copy the table as a picture you can paste">Copy image</button>
        <button style={btn()} onClick={download} disabled={!shown.length} title="Download this list as a CSV file">Download</button>
        <span style={{ color: '#64748b', fontSize: 12 }}>{cur.length ? 'Showing ' + shown.length + ' of ' + cur.length + ' · average ' + fmt(cur.reduce((a, y) => a + y.s.total, 0) / cur.length, 1) : ''}</span>
      </div>
      <div className="sc-wrap" style={{ background: '#111a2e', border: '1px solid #ffffff12', borderRadius: 12, overflow: 'auto', maxHeight: '72vh' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead><tr>
            <th style={{ ...th, width: 34 }}>#</th><th style={{ ...th, minWidth: 230, maxWidth: 260 }}>Driver</th><th style={th}>Rank</th><th style={{ ...th, textAlign: 'right' }}>Score ↓</th>{showOld && <th style={{ ...th, textAlign: 'right' }}>Old sheet</th>}<th style={{ ...th, textAlign: 'right' }}>Delivered</th>
            {KEYS.map(k => <th key={k} style={{ ...th, textAlign: 'right', width: 64 }} title={META[k].label}>{k === 'lor' ? 'LoR' : META[k].short}</th>)}
          </tr></thead>
          <tbody>
            {shown.map(({ x, place }) => {
              const low = x.r.delivered < LOW_VOLUME;
              const colour = BAND[x.s.band] || '#94a3b8';
              const cell = (k: Key, v: number | null, d: number) => { const p = x.s.parts[k]; const c = v === null ? '#64748b' : p !== null && p < 75 ? '#f87171' : p !== null && p < 90 ? '#fbbf24' : v === 0 ? '#64748b' : '#e2e8f0'; return <td key={k} style={{ ...td, textAlign: 'right', color: c, fontVariantNumeric: 'tabular-nums' }}>{v === null ? '—' : fmt(v, d)}</td>; };
              return <Fragment key={x.r.transporter_id}>
                <tr className="sc-row" onClick={() => setOpen(open === x.r.transporter_id ? '' : x.r.transporter_id)} style={{ borderTop: '1px solid #ffffff0a', cursor: 'pointer', height: 40 }}>
                  <td style={{ ...td, color: '#64748b' }}>{place}</td>
                  <td style={{ ...td, maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis' }}>{nameOf(x.r.transporter_id)}{!byTid.has(x.r.transporter_id.toLowerCase()) && <span style={{ color: '#fbbf24', fontSize: 11 }}> · not in hub</span>}{low && <div style={{ color: '#64748b', fontSize: 11, lineHeight: 1.1 }}>Low volume</div>}</td>
                  <td style={{ ...td, color: colour, fontWeight: 600 }} >{x.s.band}</td>
                  <td style={{ ...td, textAlign: 'right', color: colour, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>{fmt(x.s.total, 2)}</td>
                  {showOld && <td style={{ ...td, textAlign: 'right', color: Math.abs(x.s.oldTotal - x.s.total) >= 0.005 ? '#fbbf24' : '#64748b' }}>{fmt(x.s.oldTotal, 2)} {x.s.oldBand !== x.s.band && <span style={{ fontSize: 12 }}>({x.s.oldBand})</span>}</td>}
                  <td style={{ ...td, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{fmt(x.r.delivered)}</td>
                  {cell('dcr', x.r.dcr, 2)}{cell('dsc', x.r.dsc_dpmo, 0)}{cell('pod', x.r.pod, 2)}{cell('cc', x.r.cc, 2)}{cell('ce', x.r.ce, 0)}{cell('cdf', x.r.cdf_dpmo, 0)}{cell('lor', x.r.lor_dpmo, 0)}{cell('psb', x.r.psb, 0)}
                </tr>
                {open === x.r.transporter_id && <tr style={{ background: '#ffffff06' }}><td />
                  <td colSpan={showOld ? 13 : 12} style={{ ...td, padding: '10px 10px 14px' }}>
                    <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap' }}>
                      {KEYS.map(k => <div key={k} title={META[k].label}><div style={{ fontSize: 12, color: '#94a3b8' }}>{META[k].short} · {Math.round(settings.weights[k] * 100)}%</div><div>{x.s.parts[k] === null ? <span style={{ color: '#94a3b8' }}>no data (left out)</span> : <>{fmt(x.s.parts[k], 1)} <span style={{ color: '#94a3b8', fontSize: 12 }}>→ {fmt((x.s.parts[k] as number) * settings.weights[k], 2)} pts</span></>}</div></div>)}
                    </div>
                  </td></tr>}
              </Fragment>;
            })}
            {!shown.length && <tr><td colSpan={13} style={{ ...td, color: '#94a3b8', padding: 24 }}>{!weeks.length ? 'No scorecards yet. Use “+ Add a week” and upload the scorecard.' : cur.length ? 'No drivers match.' : 'Pick a week above.'}</td></tr>}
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
