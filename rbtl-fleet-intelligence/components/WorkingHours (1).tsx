'use client';

import {
  useEffect,
  useState,
  useMemo,
  useCallback
} from 'react';

import { browserClient } from '@/lib/supabase';

type Work = {
  driver_id: string;
  reservation_id: string;
  work_date: string;
  driver_name: string;
  clock_in: string | null;
  clock_out: string | null;
  scheduled_minutes: number;
  synced_at: string;
};

type Amendment = {
  id: number;
  driver_id: string;
  reservation_id: string;
  work_date: string;
  corrected_in: string;
  corrected_out: string;
  reason: string;
  evidence: string;
  original_in: string | null;
  original_out: string | null;
  amended_at: string;
  amended_by: string;
};

type Evidence = {
  driver_id: string;
  work_date: string;
  last_event: string | null;
  route_codes: string[] | null;
};

type Delivery = {
  driver_id: string;
  work_date: string;
  last_delivery: string | null;
  route_codes: string[] | null;
};

type Suggestion = {
  time: string;
  source: 'Last delivery' | 'Last route event';
  routes: string[];
};

const key = (r: Work | Amendment) =>
  JSON.stringify([
    r.driver_id,
    r.work_date,
    r.reservation_id
  ]);

const dayKey = (r: {
  driver_id: string;
  work_date: string;
}) =>
  JSON.stringify([r.driver_id, r.work_date]);

const local = (s: string | null) =>
  s
    ? new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Europe/London',
        dateStyle: 'short',
        timeStyle: 'short'
      }).format(new Date(s)).replace(' ', 'T')
    : '';

const dateUK = (s: string) =>
  s.split('-').reverse().join('/');

const timeUK = (s: string | null, d: string) => {
  const t = local(s);

  return t
    ? t.slice(0, 10) === d
      ? t.slice(11)
      : dateUK(t.slice(0, 10)) + ' ' + t.slice(11)
    : '—';
};

const today = () =>
  local(new Date().toISOString()).slice(0, 10);

function utc(s: string) {
  const base = Date.parse(s + 'Z');

  if (!Number.isFinite(base)) {
    throw Error('Enter a valid date and time.');
  }

  const matches = [base, base - 3600000].filter(
    t => local(new Date(t).toISOString()) === s
  );

  if (matches.length !== 1) {
    throw Error('Invalid or ambiguous UK local time.');
  }

  return new Date(matches[0]).toISOString();
}

function duration(
  start: string | null,
  finish: string | null
) {
  if (!start || !finish) return '—';

  const minutes = Math.round(
    (Date.parse(finish) - Date.parse(start)) / 60000
  );

  if (!Number.isFinite(minutes) || minutes < 0) {
    return '—';
  }

  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export default function WorkingHours() {

  const db = useMemo(() => browserClient(), []);

  const [rows, R] = useState<Work[]>([]);
  const [audit, A] = useState<Amendment[]>([]);
  const [evidence, EV] = useState<Evidence[]>([]);
  const [deliveries, LD] = useState<Delivery[]>([]);

  const [month, M] = useState(today().slice(0, 7));
  const [day, Day] = useState(today());
  const [view, View] = useState('month');
  const [search, Search] = useState('');
  const [missing, F] = useState(false);
  const [showUnconfirmed, SU] = useState(false);
  const [err, E] = useState('');
  const [modalError, ME] = useState('');
  const [loading, Loading] = useState(false);

  const [edit, S] = useState<Work | null>(null);
  const [start, I] = useState('');
  const [end, O] = useState('');
  const [reason, Q] = useState("Didn't clock out");
  const [note, N] = useState('');
  const [busy, B] = useState(false);
  const [confirmed, Confirmed] = useState(false);

  const range = useMemo(() => {

    let from: string;

    if (view === 'week') {
      const d = new Date(day + 'T00:00:00Z');
      d.setUTCDate(d.getUTCDate() - d.getUTCDay());
      from = d.toISOString().slice(0, 10);
    } else if (view === 'day') {
      from = day;
    } else {
      from = month + '-01';
    }

    const next = new Date(from + 'T00:00:00Z');

    if (view === 'week') {
      next.setUTCDate(next.getUTCDate() + 7);
    } else if (view === 'day') {
      next.setUTCDate(next.getUTCDate() + 1);
    } else {
      next.setUTCMonth(next.getUTCMonth() + 1);
    }

    return {
      from,
      to: next.toISOString().slice(0, 10)
    };

  }, [month, day, view]);

  const load = useCallback(async (
    cancelled: () => boolean = () => false
  ) => {

    E('');
    Loading(true);

    const read = async (table: string) => {

      const all: any[] = [];

      for (let offset = 0; ; offset += 500) {

        let query = db
          .from(table)
          .select('*')
          .gte('work_date', range.from)
          .lt('work_date', range.to);

        if (table === 'working_hours_amendments') {
          query = query.order('id');
        } else {
          query = query
            .order('driver_id')
            .order('work_date');

          if (table === 'working_hours') {
            query = query.order('reservation_id');
          }
        }

        const { data, error } = await query.range(
          offset,
          offset + 499
        );

        if (error) {
          throw Error(`${table}: ${error.message}`);
        }

        all.push(...(data || []));

        if (!data || data.length < 500) {
          return all;
        }
      }
    };

    try {

      const [r, a, f, d] = await Promise.all([
        read('working_hours'),
        read('working_hours_amendments'),
        read('working_hours_finish_evidence'),
        read('working_hours_last_delivery')
      ]);

      if (!cancelled()) {
        R(r);
        A(a);
        EV(f);
        LD(d);
      }

    } catch (e: any) {

      if (!cancelled()) {
        E(e.message || 'Unable to load working hours.');
        R([]);
        A([]);
        EV([]);
        LD([]);
      }

    } finally {

      if (!cancelled()) Loading(false);

    }

  }, [db, range]);

  useEffect(() => {

    let cancelled = false;

    R([]);
    A([]);
    EV([]);
    LD([]);

    void load(() => cancelled);

    const timer = setInterval(
      () => void load(() => cancelled),
      60000
    );

    return () => {
      cancelled = true;
      clearInterval(timer);
    };

  }, [load]);

  useEffect(() => {

    if (!edit) return;

    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        S(null);
      }
    };

    document.addEventListener('keydown', handler);

    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', handler);
      document.body.style.overflow = previous;
    };

  }, [edit, busy]);

  const latest = useMemo(() => {

    const map = new Map<string, Amendment>();

    [...audit]
      .sort((a, b) =>
        Date.parse(a.amended_at) -
        Date.parse(b.amended_at) || a.id - b.id
      )
      .forEach(a => map.set(key(a), a));

    return map;

  }, [audit]);

  const blocks = useMemo(() => {

    const map = new Map<string, number>();

    rows.forEach(r => {
      const k = dayKey(r);
      map.set(k, (map.get(k) || 0) + 1);
    });

    return map;

  }, [rows]);

  const finishEvidence = useMemo(() => {

    const map = new Map<string, Evidence>();

    evidence.forEach(f => {

      if (!f.last_event) return;
      if (!Number.isFinite(Date.parse(f.last_event))) return;

      const k = dayKey(f);
      const old = map.get(k);

      if (
        !old ||
        Date.parse(f.last_event) >
        Date.parse(old.last_event || '')
      ) {
        map.set(k, f);
      }

    });

    return map;

  }, [evidence]);

  const lastDelivery = useMemo(() => {

    const map = new Map<string, Delivery>();

    deliveries.forEach(d => {

      if (!d.last_delivery) return;
      if (!Number.isFinite(Date.parse(d.last_delivery))) return;

      const k = dayKey(d);
      const old = map.get(k);

      if (
        !old ||
        Date.parse(d.last_delivery) >
        Date.parse(old.last_delivery || '')
      ) {
        map.set(k, d);
      }

    });

    return map;

  }, [deliveries]);

  function validEvidence(
    r: Work,
    stamp: string | null | undefined
  ) {

    if (!stamp || !r.clock_in) return false;

    const finish = Date.parse(stamp);
    const begin = Date.parse(r.clock_in);

    if (
      !Number.isFinite(finish) ||
      !Number.isFinite(begin) ||
      finish <= begin ||
      finish > Date.now()
    ) {
      return false;
    }

    return local(stamp).slice(0, 10) === r.work_date;
  }

  function suggestion(r: Work): Suggestion | undefined {

    // Only use historical work dates.
    if (r.work_date >= today()) return undefined;

    // Never overwrite Amazon or verified amendments.
    if (r.clock_out || !r.clock_in) return undefined;
    if (latest.has(key(r))) return undefined;

    // Multiple work blocks need manual review.
    if (blocks.get(dayKey(r)) !== 1) return undefined;

    const d = lastDelivery.get(dayKey(r));
    const f = finishEvidence.get(dayKey(r));

    // First preference: successful last delivery.
    if (
      d?.last_delivery &&
      validEvidence(r, d.last_delivery)
    ) {
      return {
        time: d.last_delivery,
        source: 'Last delivery',
        routes: d.route_codes || []
      };
    }

    // Fallback: last recorded route event.
    if (
      f?.last_event &&
      validEvidence(r, f.last_event)
    ) {
      return {
        time: f.last_event,
        source: 'Last route event',
        routes: f.route_codes || []
      };
    }

    return undefined;
  }

  function unconfirmed(r: Work) {
    return r.work_date < today() && !r.clock_in && !r.clock_out &&
      !latest.has(key(r)) && !lastDelivery.has(dayKey(r)) &&
      !finishEvidence.has(dayKey(r));
  }

  function status(r: Work) {
    if (latest.has(key(r)) || r.clock_out) return 'Complete';
    const f = suggestion(r);
    if (f) return f.source;
    if (unconfirmed(r)) return 'Unconfirmed';
    if (r.work_date < today()) {
      if (!r.clock_in) return 'Missing clock in';
      if (blocks.get(dayKey(r)) !== 1) return 'Review blocks';
      return 'No Route Evidence';
    }
    return r.clock_in ? 'In progress' : 'Scheduled';
  }

  const filtered = rows.filter(r =>
    (r.driver_name + ' ' + r.driver_id).toLowerCase().includes(search.toLowerCase())
  );
  const hidden = filtered.filter(unconfirmed).length;
  const included = filtered.filter(r => showUnconfirmed || !unconfirmed(r));
  const needsReview = (r: Work) => !['Complete', 'Scheduled', 'In progress'].includes(status(r)) ||
    (status(r) === 'Complete' && !latest.has(key(r)) && !r.clock_in);
  const visible = included.filter(r => !missing || needsReview(r))
    .sort((a,b) => b.work_date.localeCompare(a.work_date) || a.driver_name.localeCompare(b.driver_name));
  const stats = {
    total: included.length,
    complete: included.filter(r => status(r) === 'Complete').length,
    delivery: included.filter(r => status(r) === 'Last delivery').length,
    event: included.filter(r => status(r) === 'Last route event').length,
    missing: included.filter(r => ['No Route Evidence','Missing clock in','Review blocks'].includes(status(r))).length
  };

  function open(r: Work) {

    const a = latest.get(key(r));
    const f = suggestion(r);

    S(r);
    ME('');
    Confirmed(false);

    I(local(a?.corrected_in || r.clock_in));

    O(local(
      a?.corrected_out ||
      r.clock_out ||
      f?.time ||
      null
    ));

    Q(a?.reason || "Didn't clock out");

    N(
      a?.evidence ||
      (f
        ? `Amazon ${f.source.toLowerCase()}: ` +
          timeUK(f.time, r.work_date) +
          '. Routes: ' +
          f.routes.join(', ') +
          '. Actual finish requires verification.'
        : '')
    );
  }

  async function save() {

    if (!edit || busy) return;

    ME('');
    B(true);

    try {

      const a = utc(start);
      const b = utc(end);

      if (
        Date.parse(b) <= Date.parse(a) ||
        Date.parse(b) > Date.now() ||
        !note.trim() ||
        !confirmed
      ) {
        throw Error(
          'Enter valid verified times, evidence and confirmation.'
        );
      }

      const { error } = await db
        .from('working_hours_amendments')
        .insert({
          driver_id: edit.driver_id,
          reservation_id: edit.reservation_id,
          work_date: edit.work_date,
          corrected_in: a,
          corrected_out: b,
          reason,
          evidence: note.trim()
        });

      if (error) throw error;

      S(null);
      await load();

    } catch (e: any) {

      ME(e.message || 'Unable to save amendment.');

    } finally {

      B(false);

    }
  }

  const colours: Record<string, string> = {
    'Complete': '#4ade80',
    'Last delivery': '#fbbf24',
    'Last route event': '#fbbf24',
    'No Route Evidence': '#f87171',
    'Missing clock in': '#f87171',
    'Review blocks': '#f87171',
    'Unconfirmed': '#94a3b8',
    'In progress': '#38bdf8',
    'Scheduled': '#94a3b8'
  };

  const editingSuggestion = edit
    ? suggestion(edit)
    : undefined;

  return (

    <section className="wh-page">

      <style>{`

        .wh-page {
          color: #e5edf8;
        }

        .wh-heading {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 16px;
          margin-bottom: 20px;
        }

        .wh-heading h2 {
          margin: 0 0 6px;
          font-size: 23px;
        }

        .wh-subtitle {
          font-size: 12px;
          color: #94a3b8;
          margin: 0;
        }

        .wh-stats {
          display: grid;
          grid-template-columns: repeat(6,minmax(0,1fr));
          gap: 12px;
          margin-bottom: 20px;
        }

        .wh-stat {
          background: rgba(30,49,73,.65);
          border: 1px solid #ffffff12;
          border-radius: 12px;
          padding: 16px;
        }

        .wh-stat span {
          display: block;
          font-size: 10px;
          font-weight: 700;
          letter-spacing: .8px;
          text-transform: uppercase;
          color: #a4b4c9;
          margin-bottom: 8px;
        }

        .wh-stat strong {
          font-size: 26px;
        }

        .wh-toolbar {
          display: flex;
          flex-wrap: wrap;
          align-items: center;
          gap: 10px;
          margin-bottom: 18px;
        }

        .wh-page input:not([type=checkbox]),
        .wh-page select,
        .wh-page textarea {
          background: #101d30;
          color: #e5edf8;
          border: 1px solid #ffffff25;
          border-radius: 8px;
          padding: 10px 12px;
          font: inherit;
          font-size: 13px;
          color-scheme: dark;
          box-sizing: border-box;
        }

        .wh-search {
          min-width: 220px;
          flex: 1;
        }

        .wh-button {
          background: #294c78;
          border: 1px solid #ffffff20;
          color: #fff;
          padding: 10px 16px;
          border-radius: 8px;
          cursor: pointer;
          font-size: 12px;
          font-weight: 600;
        }

        .wh-button:disabled {
          opacity: .45;
          cursor: not-allowed;
        }

        .wh-secondary {
          background: #ffffff08;
        }

        .wh-table-wrap {
          overflow-x: auto;
          border: 1px solid #ffffff12;
          border-radius: 12px;
        }

        .wh-table {
          width: 100%;
          border-collapse: collapse;
          font-size: 12px;
          white-space: nowrap;
        }

        .wh-table th {
          text-align: left;
          padding: 13px 12px;
          background: #243950;
          color: #b7c9df;
          text-transform: uppercase;
          font-size: 10px;
          letter-spacing: .5px;
        }

        .wh-table td {
          padding: 13px 12px;
          border-bottom: 1px solid #ffffff0a;
        }

        .wh-driver { background: none; border: 0; padding: 0; color: inherit; font: inherit; font-weight: 600; cursor: pointer; text-align: left; }
        .wh-table tbody tr:hover {
          background: #ffffff08;
        }

        .wh-status {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 5px 9px;
          border-radius: 6px;
          font-size: 11px;
          font-weight: 600;
        }

        .wh-status-dot {
          width: 6px;
          height: 6px;
          border-radius: 50%;
          background: currentColor;
        }

        .wh-muted {
          color: #64748b;
        }

        .wh-route {
          font-size: 10px;
          color: #94a3b8;
          margin-top: 4px;
        }

        .wh-overlay {
          position: fixed;
          inset: 0;
          background: rgba(3,8,18,.78);
          backdrop-filter: blur(6px);
          z-index: 99999;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 20px;
        }

        .wh-modal {
          width: min(580px,100%);
          max-height: 90vh;
          overflow-y: auto;
          background: #132136;
          border: 1px solid #3b4d66;
          border-radius: 18px;
          box-shadow: 0 30px 100px #0009;
        }

        .wh-modal-header {
          padding: 22px 24px;
          border-bottom: 1px solid #ffffff12;
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 16px;
        }

        .wh-modal-header h3 {
          margin: 0 0 6px;
          font-size: 19px;
        }

        .wh-close {
          border: 0;
          background: #ffffff0a;
          color: #a4b4c9;
          border-radius: 8px;
          width: 32px;
          height: 32px;
          font-size: 22px;
          cursor: pointer;
        }

        .wh-modal-body {
          padding: 22px 24px;
        }

        .wh-original {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 12px;
          padding: 15px;
          background: #0d192a;
          border: 1px solid #ffffff10;
          border-radius: 10px;
          margin-bottom: 18px;
        }

        .wh-original small {
          display: block;
          color: #94a3b8;
          margin-bottom: 6px;
          font-size: 10px;
          text-transform: uppercase;
        }

        .wh-original strong {
          font-size: 20px;
        }

        .wh-form-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 14px;
        }

        .wh-field {
          display: block;
          margin-bottom: 16px;
        }

        .wh-field > span {
          display: block;
          font-size: 12px;
          color: #b9c8dc;
          font-weight: 600;
          margin-bottom: 8px;
        }

        .wh-field input,
        .wh-field select,
        .wh-field textarea {
          width: 100%;
        }

        .wh-field textarea {
          resize: vertical;
          min-height: 85px;
        }

        .wh-evidence {
          border: 1px solid #fbbf2430;
          background: #fbbf240b;
          color: #fbbf24;
          padding: 12px;
          border-radius: 8px;
          font-size: 12px;
          line-height: 1.6;
          margin-bottom: 18px;
        }

        .wh-confirm {
          display: flex;
          gap: 9px;
          align-items: flex-start;
          font-size: 12px;
          line-height: 1.5;
          color: #b9c8dc;
        }

        .wh-modal-footer {
          display: flex;
          justify-content: flex-end;
          gap: 10px;
          padding: 18px 24px;
          border-top: 1px solid #ffffff12;
        }

        .wh-history {
          margin-top: 20px;
          padding-top: 16px;
          border-top: 1px solid #ffffff12;
          font-size: 12px;
          color: #94a3b8;
        }

        .wh-history summary {
          cursor: pointer;
          font-weight: 600;
        }

        .wh-history-item {
          padding: 12px 0;
          border-bottom: 1px solid #ffffff10;
          line-height: 1.7;
        }

        .wh-error {
          color: #f87171;
          font-size: 12px;
          padding: 10px;
        }

        .wh-legend {
          display: flex;
          flex-wrap: wrap;
          gap: 18px;
          font-size: 11px;
          color: #94a3b8;
          margin: 14px 0;
        }

        @media(max-width:1100px) {
          .wh-stats {
            grid-template-columns: repeat(3,1fr);
          }
        }

        @media(max-width:700px) {
          .wh-stats {
            grid-template-columns: repeat(2,1fr);
          }
        }

        @media(max-width:520px) {
          .wh-form-grid {
            grid-template-columns: 1fr;
          }
        }

      `}</style>

      <div className="wh-heading">

        <div>
          <h2>Working Hours</h2>

          <p className="wh-subtitle">
            UK local time · Time on road is elapsed time before breaks
          </p>
        </div>

        <button
          className="wh-button"
          disabled={loading}
          onClick={() => void load()}
        >
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>

      </div>

      <div className="wh-stats">

        {[
          ['Work blocks', stats.total, '#e5edf8'],
          ['Complete', stats.complete, '#4ade80'],
          ['Last delivery', stats.delivery, '#fbbf24'],
          ['Last route event', stats.event, '#fbbf24'],
          ['Unconfirmed blocks', hidden, '#94a3b8'],
          ['Missing', stats.missing, '#f87171']
        ].map(([label, value, colour]) => (

          <div className="wh-stat" key={label}>
            <span>{label}</span>

            <strong style={{ color: colour as string }}>
              {value}
            </strong>
          </div>

        ))}

      </div>

      <div className="wh-toolbar">

        <select
          value={view}
          onChange={e => View(e.target.value)}
        >
          <option value="month">Monthly</option>
          <option value="week">Weekly</option>
          <option value="day">Daily</option>
        </select>

        {view === 'month' ? (

          <input
            type="month"
            value={month}
            onChange={e => {
              if (e.target.value) {
                M(e.target.value);
                Day(e.target.value + '-01');
              }
            }}
          />

        ) : (

          <input
            type="date"
            value={day}
            onChange={e => {
              if (e.target.value) {
                Day(e.target.value);
                M(e.target.value.slice(0, 7));
              }
            }}
          />

        )}

        <input
          className="wh-search"
          placeholder="Search driver or transporter ID"
          value={search}
          onChange={e => Search(e.target.value)}
        />

        <label className="wh-confirm">

          <input
            type="checkbox"
            checked={missing}
            onChange={e => F(e.target.checked)}
          />

          Needs review only
        </label>
        <label className="wh-confirm">
          <input type="checkbox" checked={showUnconfirmed} onChange={e => SU(e.target.checked)} />
          Show Unconfirmed Blocks ({hidden})
        </label>

      </div>

      <div className="wh-legend">

        <span style={{ color: '#4ade80' }}>
          ● Complete (Amazon or verified amendment)
        </span>

        <span style={{ color: '#fbbf24' }}>
          ● Estimated elapsed to recorded activity
        </span>

        <span style={{ color: '#94a3b8' }}>
          ● Unconfirmed blocks
        </span>

        <span style={{ color: '#f87171' }}>
          ● Needs review
        </span>

      </div>

      {err && (
        <p role="alert" className="wh-error">
          {err}
        </p>
      )}

      <div className="wh-table-wrap">

        <table className="wh-table">

          <thead>

            <tr>

              {[
                'Driver', 'Date', 'Clock in', 'Clock out', 'Last delivery', 'Time on road', 'Status'
              ].map(x => <th key={x}>{x}</th>)}

            </tr>

          </thead>

          <tbody>

            {visible.map(r => {

              const a = latest.get(key(r));
              const f = suggestion(r);
              const state = status(r);
              const colour = colours[state];
              const i = a?.corrected_in || r.clock_in;
              const o = a?.corrected_out || r.clock_out;
              const d = lastDelivery.get(dayKey(r));
              const deliveryTime = !o && blocks.get(dayKey(r)) === 1 &&
                validEvidence(r, d?.last_delivery) ? d?.last_delivery || null : null;
              const elapsed = duration(i, o || f?.time || null);
              const changed = a && (a.original_in !== r.clock_in || a.original_out !== r.clock_out);
              return (
                <tr key={key(r)} onClick={() => open(r)} style={{cursor:'pointer'}}>
                  <td><button type="button" className="wh-driver" onClick={e => { e.stopPropagation(); open(r); }}>{r.driver_name}</button></td>
                  <td>{dateUK(r.work_date)}</td>
                  <td>{timeUK(i, r.work_date)}</td>
                  <td>{timeUK(o, r.work_date)}</td>
                  <td style={{color: deliveryTime ? '#fbbf24' : '#64748b'}}>{timeUK(deliveryTime,r.work_date)}</td>
                  <td style={{color: f ? '#fbbf24' : 'inherit',fontWeight:600}} title={f ? `Estimated elapsed to ${f.source.toLowerCase()}` : 'Elapsed before breaks'}>{f && elapsed !== '—' ? '~ ' : ''}{elapsed}</td>
                  <td>
                    <span className="wh-status" style={{color:colour,background:colour+'15'}} title={a ? 'Verified manual amendment' : state}>
                      <span className="wh-status-dot" />{state === 'Last delivery' ? 'Last Delivery' : state}
                    </span>
                    {state === 'Complete' && !i && <div className="wh-route">Missing clock in</div>}
                    {f?.source === 'Last route event' && <div className="wh-route">Event: {timeUK(f.time,r.work_date)}</div>}
                    {changed && <div className="wh-route">Amazon changed — review</div>}
                  </td>
                </tr>
              );
            })}

            {!visible.length && (

              <tr>

                <td
                  colSpan={7}
                  style={{
                    textAlign: 'center',
                    padding: 40,
                    color: '#94a3b8'
                  }}
                >

                  {loading
                    ? 'Loading working hours...'
                    : 'No matching working hours found.'}

                </td>

              </tr>

            )}

          </tbody>

        </table>

      </div>

      {edit && (

        <div
          className="wh-overlay"
          onClick={e => {
            if (e.target === e.currentTarget && !busy) {
              S(null);
            }
          }}
        >

          <div
            className="wh-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Amend working hours"
          >

            <div className="wh-modal-header">

              <div>

                <h3>Amend working hours</h3>

                <p className="wh-subtitle">
                  {edit.driver_name} · {dateUK(edit.work_date)}
                </p>

              </div>

              <button
                className="wh-close"
                aria-label="Close"
                disabled={busy}
                onClick={() => S(null)}
              >
                ×
              </button>

            </div>

            <div className="wh-modal-body">

              <div className="wh-original">

                <div>

                  <small>Amazon clock in</small>

                  <strong>
                    {timeUK(edit.clock_in, edit.work_date)}
                  </strong>

                </div>

                <div>

                  <small>Amazon clock out</small>

                  <strong>
                    {timeUK(edit.clock_out, edit.work_date)}
                  </strong>

                </div>

              </div>

              {editingSuggestion && (

                <div className="wh-evidence">

                  <strong>
                    {editingSuggestion.source} found
                  </strong>

                  <div style={{
                    fontSize: 24,
                    fontWeight: 700,
                    margin: '8px 0'
                  }}>

                    {timeUK(
                      editingSuggestion.time,
                      edit.work_date
                    )}

                  </div>

                  <div>

                    Routes:{' '}

                    {editingSuggestion.routes.join(', ')}

                  </div>

                  <div>

                    Elapsed to recorded activity:{' '}

                    {duration(
                      edit.clock_in,
                      editingSuggestion.time
                    )}

                  </div>

                  <div style={{ marginTop: 8 }}>

                    This is recorded route activity,
                    not a confirmed return-to-station
                    or end-of-work time. Verify the actual
                    finish before saving an amendment.

                  </div>

                </div>

              )}

              <div className="wh-form-grid">

                <label className="wh-field">

                  <span>Verified start</span>

                  <input
                    type="datetime-local"
                    value={start}
                    disabled={busy}
                    onChange={e => {
                      I(e.target.value);
                      Confirmed(false);
                    }}
                  />

                </label>

                <label className="wh-field">

                  <span>Verified finish</span>

                  <input
                    type="datetime-local"
                    value={end}
                    disabled={busy}
                    onChange={e => {
                      O(e.target.value);
                      Confirmed(false);
                    }}
                  />

                </label>

              </div>

              <label className="wh-field">

                <span>Amendment reason</span>

                <select
                  value={reason}
                  disabled={busy}
                  onChange={e => {
                    Q(e.target.value);
                    Confirmed(false);
                  }}
                >

                  {[
                    "Didn't clock out",
                    'Clocked out late',
                    'Clocked out early',
                    "Didn't clock in",
                    'Clocked in late',
                    'Flex app issue',
                    'Other'
                  ].map(x => (
                    <option key={x}>{x}</option>
                  ))}

                </select>

              </label>

              <label className="wh-field">

                <span>Evidence / additional notes</span>

                <textarea
                  placeholder="Enter evidence supporting the actual finish time..."
                  value={note}
                  disabled={busy}
                  onChange={e => {
                    N(e.target.value);
                    Confirmed(false);
                  }}
                />

              </label>

              <label className="wh-confirm">

                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={busy}
                  onChange={e => Confirmed(e.target.checked)}
                />

                I have verified these times against the
                available evidence and confirm they represent
                the driver's actual working period.

              </label>

              {modalError && (

                <p role="alert" className="wh-error">
                  {modalError}
                </p>

              )}

              <details className="wh-history">

                <summary>

                  Amendment history ({

                    audit.filter(
                      a => key(a) === key(edit)
                    ).length

                  })

                </summary>

                {audit
                  .filter(a => key(a) === key(edit))
                  .sort((a, b) => b.id - a.id)
                  .map(a => (

                    <div
                      key={a.id}
                      className="wh-history-item"
                    >

                      <strong>
                        {local(a.amended_at)}
                      </strong>

                      <div>{a.amended_by}</div>

                      <div>
                        {local(a.corrected_in)}
                        {' — '}
                        {local(a.corrected_out)}
                      </div>

                      <div>{a.reason}</div>

                      <div>{a.evidence}</div>

                    </div>

                  ))}

              </details>

            </div>

            <div className="wh-modal-footer">

              <button
                className="wh-button wh-secondary"
                disabled={busy}
                onClick={() => S(null)}
              >
                Cancel
              </button>

              <button
                className="wh-button"
                disabled={
                  busy ||
                  !start ||
                  !end ||
                  !note.trim() ||
                  !confirmed
                }
                onClick={() => void save()}
              >
                {busy ? 'Saving...' : 'Save amendment'}
              </button>

            </div>

          </div>

        </div>

      )}

    </section>

  );
}
