// Driver scorecard scoring. Same measures, weights, thresholds and rank bands as the Google Sheet, with one fix:
// for "higher is better" measures (DCR, CC, POD) the sheet scored between two levels backwards; here a better result always scores higher.
export const KEYS = ['dcr', 'dsc', 'pod', 'cc', 'ce', 'cdf', 'lor', 'psb'] as const;
export type Key = (typeof KEYS)[number];
export type Settings = {
  weights: Record<Key, number>;
  thresholds: Record<Exclude<Key, 'ce'>, number[]>;
  nvalues: Record<Exclude<Key, 'ce'>, number[]>;
  ceZeroAt: number;
  bands: { fantasticPlus: number; fantastic: number; great: number; fair: number };
};
export const META: Record<Key, { label: string; short: string; higher: boolean; unit: string; col: string }> = {
  dcr: { label: 'Delivery Completion Rate', short: 'DCR', higher: true, unit: '%', col: 'dcr' },
  dsc: { label: 'Delivery Success Conditions (DPMO)', short: 'DSC', higher: false, unit: 'DPMO', col: 'dsc_dpmo' },
  pod: { label: 'Photo on Delivery', short: 'POD', higher: true, unit: '%', col: 'pod' },
  cc: { label: 'Contact Compliance', short: 'CC', higher: true, unit: '%', col: 'cc' },
  ce: { label: 'Customer Escalation', short: 'CE', higher: false, unit: 'count', col: 'ce' },
  cdf: { label: 'Customer Delivery Feedback (DPMO)', short: 'CDF', higher: false, unit: 'DPMO', col: 'cdf_dpmo' },
  lor: { label: 'Lost on Road (DPMO)', short: 'LOR', higher: false, unit: 'DPMO', col: 'lor_dpmo' },
  psb: { label: 'Pickup Success Behaviour', short: 'PSB', higher: false, unit: 'count', col: 'psb' },
};
export const DEFAULTS: Settings = {
  weights: { dcr: 0.25, dsc: 0.25, pod: 0.1, cc: 0.1, ce: 0.1, cdf: 0.05, lor: 0.05, psb: 0.1 },
  thresholds: { dcr: [100, 99.2, 98.85, 98.6], dsc: [0, 945, 1245, 1545], pod: [100, 99, 98, 97], cc: [100, 99, 97.5, 95], cdf: [0, 4709, 5565, 7070], lor: [0, 20, 60, 130], psb: [0, 3, 7, 12] },
  nvalues: { dcr: [100, 90, 75, 50], dsc: [100, 80, 70, 50], pod: [100, 70, 55, 50], cc: [100, 70, 55, 50], cdf: [100, 90, 75, 50], lor: [100, 90, 75, 50], psb: [100, 90, 75, 50] },
  ceZeroAt: 1,
  bands: { fantasticPlus: 92, fantastic: 85, great: 70, fair: 50 },
};
// A measure Amazon shows as "-" (no data, e.g. very few deliveries) is null: it is left out and the other weights are scaled up to fill the gap.
export type Raw = { transporter_id: string; delivered: number; dcr: number | null; dsc_dpmo: number | null; lor_dpmo: number | null; pod: number | null; cc: number | null; ce: number; cdf_dpmo: number | null; psb: number };
export type Scored = { parts: Record<Key, number | null>; total: number; band: string; oldTotal: number; oldBand: string };

// Score one measure: straight line between the four levels. 'old' reproduces the sheet's backwards version for higher-is-better measures.
function line(x: number, T: number[], N: number[], higher: boolean, old: boolean): number {
  const atLeast = (a: number, b: number) => (higher ? a >= b : a <= b);
  if (atLeast(x, T[0])) return N[0];
  for (let i = 0; i < 3; i++) {
    if (atLeast(x, T[i + 1])) {
      const span = T[i] - T[i + 1];
      if (span === 0) return N[i + 1];
      const f = (x - T[i + 1]) / span;
      return old && higher ? N[i] + (N[i + 1] - N[i]) * f : N[i + 1] + (N[i] - N[i + 1]) * f;
    }
  }
  return 0;
}
export function bandOf(total: number, b: Settings['bands']): string {
  const t = Math.round(total * 100) / 100;
  return t >= b.fantasticPlus ? 'Fantastic Plus' : t >= b.fantastic ? 'Fantastic' : t >= b.great ? 'Great' : t >= b.fair ? 'Fair' : 'Poor';
}
export function score(r: Raw, s: Settings): Scored {
  const val: Record<Key, number | null> = { dcr: r.dcr, dsc: r.dsc_dpmo, pod: r.pod, cc: r.cc, ce: r.ce, cdf: r.cdf_dpmo, lor: r.lor_dpmo, psb: r.psb };
  const wAll = KEYS.reduce((a, k) => a + s.weights[k], 0);
  const run = (old: boolean) => {
    const parts = {} as Record<Key, number | null>;
    let total = 0, wUsed = 0;
    for (const k of KEYS) {
      const x = val[k];
      if (x === null || x === undefined) { parts[k] = null; continue; }
      parts[k] = k === 'ce' ? (x >= s.ceZeroAt ? 0 : 100) : line(x, s.thresholds[k], s.nvalues[k], META[k].higher, old);
      total += (parts[k] as number) * s.weights[k];
      wUsed += s.weights[k];
    }
    return { parts, total: wUsed > 0 ? (total / wUsed) * wAll : 0 };
  };
  const a = run(false), o = run(true);
  return { parts: a.parts, total: a.total, band: bandOf(a.total, s.bands), oldTotal: o.total, oldBand: bandOf(o.total, s.bands) };
}
export function mergeSettings(saved: Partial<Settings> | null | undefined): Settings {
  const d = JSON.parse(JSON.stringify(DEFAULTS)) as Settings;
  if (!saved) return d;
  return { weights: { ...d.weights, ...(saved.weights || {}) }, thresholds: { ...d.thresholds, ...(saved.thresholds || {}) }, nvalues: { ...d.nvalues, ...(saved.nvalues || {}) }, ceZeroAt: saved.ceZeroAt ?? d.ceZeroAt, bands: { ...d.bands, ...(saved.bands || {}) } };
}
// Check a settings object before saving: levels must run from best to worst.
export function problems(s: Settings): string[] {
  const out: string[] = [];
  for (const k of KEYS) {
    if (k === 'ce') continue;
    const T = s.thresholds[k], N = s.nvalues[k];
    if ([...T, ...N].some(v => !Number.isFinite(v))) { out.push(META[k].short + ': every box needs a number'); continue; }
    for (let i = 0; i < 3; i++) if (META[k].higher ? T[i] < T[i + 1] : T[i] > T[i + 1]) { out.push(META[k].short + ': levels must run from best to worst (' + (META[k].higher ? 'highest first' : 'lowest first') + ')'); break; }
    for (let i = 0; i < 3; i++) if (N[i] < N[i + 1]) { out.push(META[k].short + ': scores must go down from level 1 to level 4'); break; }
  }
  const w = KEYS.reduce((a, k) => a + (Number(s.weights[k]) || 0), 0);
  if (Math.abs(w - 1) > 0.0005) out.push('Weights add up to ' + (w * 100).toFixed(1) + '%, they must add up to 100%');
  const b = s.bands;
  if (!(b.fantasticPlus > b.fantastic && b.fantastic > b.great && b.great > b.fair)) out.push('Rank bands must go down from Fantastic Plus to Fair');
  return out;
}
// Reads a scorecard pasted from Amazon, or read from an uploaded file. If there is a header line (Transporter ID, Delivered, DCR, ...) the columns are found by name;
// otherwise they are taken in the sheet's order: Transporter ID, Delivered, DCR, DSC DPMO, LOR DPMO, POD, CC, CE, CDF DPMO, PSB.
type Col = 'tid' | 'delivered' | 'dcr' | 'dsc_dpmo' | 'lor_dpmo' | 'pod' | 'cc' | 'ce' | 'cdf_dpmo' | 'psb';
const ORDER: Exclude<Col, 'tid'>[] = ['delivered', 'dcr', 'dsc_dpmo', 'lor_dpmo', 'pod', 'cc', 'ce', 'cdf_dpmo', 'psb'];
function colOf(h: string): Col | null {
  const n = h.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!n) return null;
  if (n.startsWith('transporter') || n === 'tpid') return 'tid';
  if (n === 'delivered' || n === 'packagesdelivered' || n === 'deliveredpackages' || n === 'deliveries') return 'delivered';
  if (n.startsWith('dcr') || n.startsWith('deliverycompletion')) return 'dcr';
  if (n.startsWith('dsc') || n.includes('deliverysuccess')) return 'dsc_dpmo';
  if (n.startsWith('lor') || n.includes('lostonroad')) return 'lor_dpmo';
  if (n.startsWith('pod') || n.includes('photoondelivery')) return 'pod';
  if (n.startsWith('cdf') || n.includes('customerdeliveryfeedback')) return 'cdf_dpmo';
  if (n.startsWith('cc') || n.includes('contactcompliance')) return 'cc';
  if (n === 'ce' || n.startsWith('cedpmo') || n.includes('customerescalation')) return 'ce';
  if (n.startsWith('psb') || n.includes('pickupsuccess')) return 'psb';
  return null;
}
export function parsePaste(text: string): Raw[] {
  const pct = new Set<Col>(['dcr', 'pod', 'cc']);
  const nullable = new Set<Col>(['dcr', 'dsc_dpmo', 'lor_dpmo', 'pod', 'cc', 'cdf_dpmo']);
  const num = (v: string | undefined, isPct: boolean): number | null => {
    const t = String(v ?? '').trim();
    if (!t || t === '-' || t === '—' || /^n\/?a$/i.test(t)) return null;
    const hasPct = t.includes('%');
    const n = parseFloat(t.replace(/[%,\s]/g, ''));
    if (!Number.isFinite(n)) return null;
    return isPct && !hasPct && n <= 1 && n > 0 ? Math.round(n * 10000) / 100 : n;
  };
  const out: Raw[] = [];
  const seen = new Set<string>();
  let map: Col[] | null = null; // header-based column map (index -> column)
  for (const line of text.split(/\r?\n/)) {
    const c = line.split(/\t| {2,}/).map(x => x.trim());
    const cols = c.map(colOf);
    if (cols.includes('tid') && cols.filter(Boolean).length >= 5) { map = cols as Col[]; continue; }
    const i = c.findIndex(x => /^A[A-Z0-9]{9,}$/.test(x));
    if (i < 0) continue;
    const id = c[i];
    if (seen.has(id)) continue;
    seen.add(id);
    const row: Raw = { transporter_id: id, delivered: 0, dcr: null, dsc_dpmo: null, lor_dpmo: null, pod: null, cc: null, ce: 0, cdf_dpmo: null, psb: 0 };
    const put = (col: Exclude<Col, 'tid'>, v: string | undefined) => { const n = num(v, pct.has(col)); (row as unknown as Record<string, number | null>)[col] = n === null && !nullable.has(col) ? 0 : n; };
    if (map) { map.forEach((col, j) => { if (col && col !== 'tid') put(col, c[j]); }); }
    else { const v = c.slice(i + 1); ORDER.forEach((col, j) => put(col, v[j])); }
    out.push(row);
  }
  return out;
}

// Amazon's weekly DSP scorecard PDF: the driver table lines look like "1 A17J064WWEHP07 917 99.14% 1091 0 100.00% 100.00% 0 5453 0.00".
export function pdfTextToTable(text: string): { table: string; week: number | null; year: number | null } {
  const lines: string[] = [];
  for (const l of text.split(/\r?\n/)) {
    const m = /^\s*\d+\s+(A[A-Z0-9]{9,})\s+(.+)$/.exec(l);
    if (m) lines.push([m[1], ...m[2].trim().split(/\s+/)].join('\t'));
  }
  const w = /Week\s+(\d{1,2})\s*-?\s*(20\d{2})/.exec(text.replace(/\s+/g, ' '));
  return { table: lines.join('\n'), week: w ? +w[1] : null, year: w ? +w[2] : null };
}
