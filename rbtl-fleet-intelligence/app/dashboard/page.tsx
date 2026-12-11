
'use client';

import { useEffect, useState, useMemo } from 'react';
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

type FinishEvidence = {
    driver_id: string;
    work_date: string;
    last_event: string;
    route_codes: string[];
};

type LastDelivery = {
    driver_id: string;
    work_date: string;
    last_delivery: string;
    route_codes: string[];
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
}) => JSON.stringify([r.driver_id, r.work_date]);

const local = (s: string | null) =>
    s
        ? new Intl.DateTimeFormat('sv-SE', {
            timeZone: 'Europe/London',
            dateStyle: 'short',
            timeStyle: 'short'
        }).format(new Date(s)).replace(' ', 'T')
        : '';

const today = () =>
    local(new Date().toISOString()).slice(0, 10);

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

function utc(s: string) {
    const base = Date.parse(s + 'Z');

    const matches = [
        base,
        base - 3600000
    ].filter(t =>
        Number.isFinite(t) &&
        local(new Date(t).toISOString()) === s
    );

    if (matches.length !== 1) {
        throw Error(
            'Invalid or ambiguous UK local time.'
        );
    }

    return new Date(matches[0]).toISOString();
}

function elapsed(
    start: string | null,
    end: string | null
) {
    if (!start || !end) return '—';

    const minutes = Math.round(
        (Date.parse(end) - Date.parse(start)) / 60000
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
    const [evidence, EV] = useState<FinishEvidence[]>([]);
    const [deliveries, LD] = useState<LastDelivery[]>([]);

    const [month, M] = useState(today().slice(0, 7));
    const [day, Day] = useState(today());
    const [view, View] = useState('month');

    const [search, Search] = useState('');
    const [missing, F] = useState(false);
    const [statusFilter, SF] = useState('all');

    const [err, E] = useState('');
    const [loading, Loading] = useState(false);

    const [edit, S] = useState<Work | null>(null);
    const [start, I] = useState('');
    const [end, O] = useState('');
    const [reason, Q] = useState("Didn't clock out");
    const [note, N] = useState('');
    const [busy, B] = useState(false);

    const [verified, V] = useState(false);
    const [modalError, ME] = useState('');

    useEffect(() => {

        let cancelled = false;

        async function load() {

            E('');
            Loading(true);

            let from: string;
            let to: string;

            if (view === 'week') {

                const d = new Date(day + 'T00:00:00Z');

                d.setUTCDate(
                    d.getUTCDate() - d.getUTCDay()
                );

                from = d.toISOString().slice(0, 10);

                d.setUTCDate(d.getUTCDate() + 7);

                to = d.toISOString().slice(0, 10);

            } else if (view === 'day') {

                from = day;

                const d = new Date(day + 'T00:00:00Z');

                d.setUTCDate(d.getUTCDate() + 1);

                to = d.toISOString().slice(0, 10);

            } else {

                from = month + '-01';

                const d = new Date(from + 'T00:00:00Z');

                d.setUTCMonth(d.getUTCMonth() + 1);

                to = d.toISOString().slice(0, 10);
            }

            async function read(table: string) {

                const all: any[] = [];

                for (let i = 0; ; i += 500) {

                    let query = db
                        .from(table)
                        .select('*')
                        .gte('work_date', from)
                        .lt('work_date', to);

                    if (table === 'working_hours_amendments') {

                        query = query.order('id');

                    } else {

                        query = query
                            .order('work_date')
                            .order('driver_id');

                        if (table === 'working_hours') {
                            query = query.order('reservation_id');
                        }
                    }

                    const { data, error } =
                        await query.range(i, i + 499);

                    if (error) throw error;

                    all.push(...(data || []));

                    if (!data || data.length < 500) {
                        return all;
                    }
                }
            }

            try {

                const [r, a, f, d] = await Promise.all([
                    read('working_hours'),
                    read('working_hours_amendments'),
                    read('working_hours_finish_evidence'),
                    read('working_hours_last_delivery')
                ]);

                if (cancelled) return;

                R(r);
                A(a);
                EV(f);
                LD(d);

            } catch (e: any) {

                if (cancelled) return;

                E(e.message);

                R([]);
                A([]);
                EV([]);
                LD([]);

            } finally {

                if (!cancelled) Loading(false);
            }
        }

        void load();

        const timer = setInterval(
            () => void load(),
            60000
        );

        return () => {
            cancelled = true;
            clearInterval(timer);
        };

    }, [db, month, view, day]);

    const [refreshKey, Refresh] = useState(0);

    // Refresh the current view after saving or
    // pressing the refresh button.
    useEffect(() => {

        if (!refreshKey) return;

        let cancelled = false;

        async function refreshAmendments() {

            try {

                const dates = rows.map(r => r.work_date).sort();

                if (!dates.length) return;

                const all: Amendment[] = [];

                for (let i = 0; ; i += 500) {

                    const { data, error } = await db
                        .from('working_hours_amendments')
                        .select('*')
                        .gte('work_date', dates[0])
                        .lte('work_date', dates[dates.length - 1])
                        .order('id')
                        .range(i, i + 499);

                    if (error) throw error;

                    all.push(...(data || []));

                    if (!data || data.length < 500) break;
                }

                if (!cancelled) A(all);

            } catch (e: any) {

                if (!cancelled) E(e.message);
            }
        }

        void refreshAmendments();

        return () => {
            cancelled = true;
        };

    }, [refreshKey, db, rows]);

    const latest = useMemo(() => {

        const map = new Map<string, Amendment>();

        for (const a of audit) {

            const previous = map.get(key(a));

            if (!previous || a.id > previous.id) {
                map.set(key(a), a);
            }
        }

        return map;

    }, [audit]);

    const deliveryMap = useMemo(() =>
        new Map(
            deliveries.map(d => [dayKey(d), d])
        ),
        [deliveries]
    );

    const finishMap = useMemo(() =>
        new Map(
            evidence.map(f => [dayKey(f), f])
        ),
        [evidence]
    );

    const blockCounts = useMemo(() => {

        const map = new Map<string, number>();

        for (const r of rows) {

            const k = dayKey(r);

            map.set(k, (map.get(k) || 0) + 1);
        }

        return map;

    }, [rows]);

    function lastDelivery(r: Work) {

        const d = deliveryMap.get(dayKey(r));

        if (!d || !r.clock_in) return undefined;

        if (blockCounts.get(dayKey(r)) !== 1) {
            return undefined;
        }

        if (
            Date.parse(d.last_delivery) <=
            Date.parse(r.clock_in)
        ) {
            return undefined;
        }

        return d;
    }

    function finishEvidence(r: Work) {

        const f = finishMap.get(dayKey(r));

        if (!f || !r.clock_in) return undefined;

        if (blockCounts.get(dayKey(r)) !== 1) {
            return undefined;
        }

        if (
            Date.parse(f.last_event) <=
            Date.parse(r.clock_in)
        ) {
            return undefined;
        }

        return f;
    }

    function status(r: Work) {

        if (latest.has(key(r))) {
            return 'Corrected';
        }

        if (r.clock_in && r.clock_out) {
            return 'Complete';
        }

        if (r.work_date >= today()) {

            return r.clock_in
                ? 'In progress'
                : 'Scheduled / unconfirmed';
        }

        if (!r.clock_in || r.clock_out) {
            return 'Missing time';
        }

        if (lastDelivery(r)) {
            return 'Last delivery';
        }

        if (finishEvidence(r)) {
            return 'Estimated finish';
        }

        return 'Missing time';
    }

    function colour(s: string) {

        switch (s) {

            case 'Complete':
                return '#4ade80';

            case 'Corrected':
                return '#60a5fa';

            case 'Last delivery':
            case 'Estimated finish':
                return '#fbbf24';

            case 'Missing time':
                return '#ef4444';

            default:
                return '#94a3b8';
        }
    }

    const filtered = rows.filter(r => {

        const s = status(r);

        const matchesSearch =
            (r.driver_name + ' ' + r.driver_id)
                .toLowerCase()
                .includes(search.toLowerCase());

        const matchesMissing =
            !missing ||
            (
                r.work_date < today() &&
                (!r.clock_in || !r.clock_out) &&
                !latest.has(key(r))
            );

        const matchesStatus =
            statusFilter === 'all' ||
            s === statusFilter;

        return (
            matchesSearch &&
            matchesMissing &&
            matchesStatus
        );

    }).sort((a, b) =>

        b.work_date.localeCompare(a.work_date) ||
        a.driver_name.localeCompare(b.driver_name)

    );

    function open(r: Work) {

        const a = latest.get(key(r));

        const d = lastDelivery(r);
        const f = finishEvidence(r);

        S(r);
        ME('');
        V(false);

        I(local(a?.corrected_in || r.clock_in));

        // Evidence is displayed separately.
        // Never silently use delivery time as clock-out.
        O(local(a?.corrected_out || r.clock_out));

        Q(a?.reason || (
            !r.clock_in
                ? "Didn't clock in"
                : "Didn't clock out"
        ));

        N(a?.evidence || (
            d
                ? 'Amazon last successful delivery: ' +
                  local(d.last_delivery) +
                  '. Routes: ' +
                  d.route_codes.join(', ') +
                  '. Actual finish requires verification.'
                : f
                    ? 'Amazon last driver event: ' +
                      local(f.last_event) +
                      '. Not confirmed RTS or clock-out.'
                    : ''
        ));
    }

    async function save() {

        if (!edit || !verified) return;

        B(true);
        ME('');

        try {

            const a = utc(start);
            const b = utc(end);

            if (Date.parse(b) <= Date.parse(a)) {
                throw Error('Finish must be after start.');
            }

            if (Date.parse(b) > Date.now()) {
                throw Error('Finish cannot be in the future.');
            }

            if (!note.trim()) {
                throw Error('Enter supporting evidence.');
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

            Refresh(v => v + 1);

        } catch (e: any) {

            ME(e.message);

        } finally {

            B(false);
        }
    }

    const completeCount =
        rows.filter(r => status(r) === 'Complete').length;

    const correctedCount =
        rows.filter(r => status(r) === 'Corrected').length;

    const deliveryCount =
        rows.filter(r => status(r) === 'Last delivery').length;

    const estimatedCount =
        rows.filter(r => status(r) === 'Estimated finish').length;

    const missingCount =
        rows.filter(r => status(r) === 'Missing time').length;

    return (

        <section className="wh-page">

            <style>{`

                .wh-page {
                    color: #e2e8f0;
                }

                .wh-summary {
                    display: grid;
                    grid-template-columns:
                        repeat(auto-fit, minmax(135px, 1fr));
                    gap: 12px;
                    margin: 20px 0;
                }

                .wh-stat {
                    background: #142237;
                    border: 1px solid #334155;
                    padding: 16px;
                    border-radius: 12px;
                }

                .wh-stat small {
                    color: #94a3b8;
                    display: block;
                    margin-bottom: 8px;
                }

                .wh-stat strong {
                    font-size: 26px;
                }

                .wh-toolbar {
                    display: flex;
                    align-items: center;
                    flex-wrap: wrap;
                    gap: 10px;
                    margin: 18px 0;
                }

                .wh-page input:not([type=checkbox]),
                .wh-page select,
                .wh-page textarea {
                    background: #0c1728;
                    color: #e2e8f0;
                    border: 1px solid #40536c;
                    border-radius: 8px;
                    padding: 10px 12px;
                }

                .wh-page button {
                    background: #1e334d;
                    color: white;
                    border: 1px solid #40536c;
                    padding: 9px 15px;
                    border-radius: 8px;
                    cursor: pointer;
                }

                .wh-page button:disabled {
                    opacity: .45;
                    cursor: not-allowed;
                }

                .wh-table-wrap {
                    overflow-x: auto;
                    border: 1px solid #334155;
                    border-radius: 12px;
                }

                .wh-table {
                    width: 100%;
                    border-collapse: collapse;
                    white-space: nowrap;
                    font-size: 13px;
                }

                .wh-table th {
                    background: #142237;
                    color: #94a3b8;
                    text-align: left;
                    font-size: 12px;
                    padding: 14px 12px;
                }

                .wh-table td {
                    padding: 14px 12px;
                    border-bottom: 1px solid #ffffff0d;
                }

                .wh-table tr:hover td {
                    background: #ffffff06;
                }

                .wh-badge {
                    display: inline-block;
                    border-radius: 6px;
                    padding: 6px 9px;
                    font-size: 12px;
                    font-weight: 600;
                }

                .wh-overlay {
                    position: fixed;
                    inset: 0;
                    background: #000b;
                    z-index: 9999;
                    display: grid;
                    place-items: center;
                    padding: 20px;
                }

                .wh-modal {
                    width: min(650px, 100%);
                    max-height: 90vh;
                    overflow: auto;
                    background: #142237;
                    border: 1px solid #40536c;
                    border-radius: 18px;
                    padding: 24px;
                    box-shadow: 0 24px 80px #0008;
                }

                .wh-modal label {
                    display: block;
                    margin: 14px 0;
                }

                .wh-modal input:not([type=checkbox]),
                .wh-modal select,
                .wh-modal textarea {
                    display: block;
                    width: 100%;
                    margin: 8px 0;
                    box-sizing: border-box;
                }

                .wh-modal textarea {
                    min-height: 100px;
                }

                .wh-modal button {
                    margin: 10px 8px 0 0;
                }

                .wh-evidence {
                    background: #fbbf2410;
                    border: 1px solid #fbbf2440;
                    color: #fbbf24;
                    padding: 14px;
                    border-radius: 10px;
                    margin: 15px 0;
                }

            `}</style>

            <h2>Working Hours</h2>

            <p style={{ color: '#94a3b8' }}>
                UK local time · Elapsed hours before breaks
                · Delivery evidence is not a verified finish.
            </p>

            <div className="wh-summary">

                {[
                    ['Total blocks', rows.length, '#e2e8f0'],
                    ['Complete', completeCount, '#4ade80'],
                    ['Corrected', correctedCount, '#60a5fa'],
                    ['Last delivery', deliveryCount, '#fbbf24'],
                    ['Estimated', estimatedCount, '#fbbf24'],
                    ['Missing time', missingCount, '#ef4444']
                ].map(([label, count, c]) => (

                    <div className="wh-stat" key={label}>

                        <small>{label}</small>

                        <strong style={{ color: String(c) }}>
                            {count}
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
                            if (e.target.value) M(e.target.value);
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
                    placeholder="Search driver or ID"
                    value={search}
                    onChange={e => Search(e.target.value)}
                />

                <select
                    value={statusFilter}
                    onChange={e => SF(e.target.value)}
                >
                    <option value="all">All statuses</option>
                    <option>Complete</option>
                    <option>Corrected</option>
                    <option>Last delivery</option>
                    <option>Estimated finish</option>
                    <option>Missing time</option>
                    <option>In progress</option>
                    <option>Scheduled / unconfirmed</option>
                </select>

                <label>
                    <input
                        type="checkbox"
                        checked={missing}
                        onChange={e => F(e.target.checked)}
                    />
                    {' '}Missing times only
                </label>

                <button
                    onClick={() => window.location.reload()}
                >
                    Refresh
                </button>

            </div>

            <p style={{ color: '#94a3b8' }}>
                {loading ? 'Refreshing… · ' : ''}
                Showing {filtered.length} of {rows.length} blocks
            </p>

            {err && (
                <p role="alert" style={{ color: '#ef4444' }}>
                    {err}
                </p>
            )}

            <div className="wh-table-wrap">

                <table className="wh-table">

                    <thead>

                        <tr>

                            {[
                                'Date',
                                'Driver',
                                'Amazon IN',
                                'Amazon OUT',
                                'Verified IN',
                                'Verified OUT',
                                'Last delivery',
                                'Last event',
                                'Elapsed',
                                'Status',
                                ''
                            ].map(x => (
                                <th key={x}>{x}</th>
                            ))}

                        </tr>

                    </thead>

                    <tbody>

                        {filtered.map(r => {

                            const a = latest.get(key(r));
                            const d = lastDelivery(r);
                            const f = finishEvidence(r);

                            const s = status(r);
                            const c = colour(s);

                            const i =
                                a?.corrected_in || r.clock_in;

                            const o =
                                a?.corrected_out || r.clock_out;

                            const reference =
                                s === 'Last delivery'
                                    ? d?.last_delivery
                                    : s === 'Estimated finish'
                                        ? f?.last_event
                                        : undefined;

                            return (

                                <tr
                                    key={key(r)}
                                    style={{
                                        background:
                                            s === 'Missing time'
                                                ? '#ef44440c'
                                                : undefined
                                    }}
                                >

                                    <td>{dateUK(r.work_date)}</td>

                                    <td style={{ fontWeight: 600 }}>
                                        {r.driver_name}
                                    </td>

                                    <td>
                                        {timeUK(r.clock_in, r.work_date)}
                                    </td>

                                    <td>
                                        {timeUK(r.clock_out, r.work_date)}
                                    </td>

                                    <td>
                                        {a
                                            ? timeUK(i, r.work_date)
                                            : '—'}
                                    </td>

                                    <td>
                                        {a
                                            ? timeUK(o, r.work_date)
                                            : '—'}
                                    </td>

                                    <td
                                        style={{ color: d ? '#fbbf24' : '#64748b' }}
                                        title={d?.route_codes.join(', ')}
                                    >
                                        {timeUK(
                                            d?.last_delivery || null,
                                            r.work_date
                                        )}
                                    </td>

                                    <td
                                        style={{ color: f ? '#94a3b8' : '#64748b' }}
                                        title={f?.route_codes.join(', ')}
                                    >
                                        {timeUK(
                                            f?.last_event || null,
                                            r.work_date
                                        )}
                                    </td>

                                    <td>

                                        {i && o ? (

                                            elapsed(i, o)

                                        ) : reference ? (

                                            <span
                                                style={{ color: '#fbbf24' }}
                                                title="Elapsed to evidence only; not verified working hours"
                                            >
                                                {elapsed(i, reference)}
                                                <small style={{ display: 'block' }}>
                                                    To {s === 'Last delivery'
                                                        ? 'delivery'
                                                        : 'last event'}
                                                </small>
                                            </span>

                                        ) : '—'}

                                    </td>

                                    <td>

                                        <span
                                            className="wh-badge"
                                            style={{
                                                color: c,
                                                background: c + '18'
                                            }}
                                        >
                                            ● {s}
                                        </span>

                                        {a && (
                                            a.original_in !== r.clock_in ||
                                            a.original_out !== r.clock_out
                                        ) && (
                                            <small style={{
                                                display: 'block',
                                                color: '#fbbf24',
                                                marginTop: 5
                                            }}>
                                                Amazon changed — review
                                            </small>
                                        )}

                                        {(blockCounts.get(dayKey(r)) || 0) > 1 &&
                                            !r.clock_out && (
                                                <small style={{
                                                    display: 'block',
                                                    color: '#94a3b8'
                                                }}>
                                                    Multiple blocks — review
                                                </small>
                                            )}

                                    </td>

                                    <td>
                                        <button onClick={() => open(r)}>
                                            Edit
                                        </button>
                                    </td>

                                </tr>

                            );

                        })}

                        {!filtered.length && (
                            <tr>
                                <td colSpan={11}>
                                    {loading
                                        ? 'Loading working hours…'
                                        : 'No matching records.'}
                                </td>
                            </tr>
                        )}

                    </tbody>

                </table>

            </div>

            {edit && (

                <div className="wh-overlay">

                    <div
                        className="wh-modal"
                        role="dialog"
                        aria-modal="true"
                        aria-label="Amend working hours"
                    >

                        <h3>{edit.driver_name}</h3>

                        <p style={{ color: '#94a3b8' }}>
                            {dateUK(edit.work_date)}
                        </p>

                        <p>
                            Amazon IN: {timeUK(
                                edit.clock_in,
                                edit.work_date
                            )}
                            {' · '}
                            Amazon OUT: {timeUK(
                                edit.clock_out,
                                edit.work_date
                            )}
                        </p>

                        {(lastDelivery(edit) ||
                            finishEvidence(edit)) && (

                            <div className="wh-evidence">

                                <strong>Available evidence</strong>

                                {lastDelivery(edit) && (

                                    <p>
                                        Last delivery: {timeUK(
                                            lastDelivery(edit)!.last_delivery,
                                            edit.work_date
                                        )}
                                        {' · '}
                                        {lastDelivery(edit)!.route_codes.join(', ')}
                                    </p>

                                )}

                                {finishEvidence(edit) && (

                                    <p>
                                        Last driver event: {timeUK(
                                            finishEvidence(edit)!.last_event,
                                            edit.work_date
                                        )}
                                    </p>

                                )}

                                <small>
                                    These timestamps do not confirm
                                    the driver's actual finish time.
                                </small>

                            </div>

                        )}

                        <label>
                            Verified start

                            <input
                                type="datetime-local"
                                value={start}
                                onChange={e => {
                                    I(e.target.value);
                                    V(false);
                                }}
                            />
                        </label>

                        <label>
                            Verified finish

                            <input
                                type="datetime-local"
                                value={end}
                                onChange={e => {
                                    O(e.target.value);
                                    V(false);
                                }}
                            />
                        </label>

                        <label>

                            Amendment reason

                            <select
                                value={reason}
                                onChange={e => {
                                    Q(e.target.value);
                                    V(false);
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

                        <label>

                            Evidence / supporting details

                            <textarea
                                value={note}
                                onChange={e => {
                                    N(e.target.value);
                                    V(false);
                                }}
                            />

                        </label>

                        <label>

                            <input
                                type="checkbox"
                                checked={verified}
                                onChange={e => V(e.target.checked)}
                            />

                            {' '}I have verified the actual start
                            and finish times.

                        </label>

                        {modalError && (
                            <p role="alert" style={{ color: '#ef4444' }}>
                                {modalError}
                            </p>
                        )}

                        <button
                            disabled={
                                busy ||
                                !start ||
                                !end ||
                                !note.trim() ||
                                !verified
                            }
                            onClick={() => void save()}
                        >
                            {busy ? 'Saving…' : 'Save amendment'}
                        </button>

                        <button
                            disabled={busy}
                            onClick={() => S(null)}
                        >
                            Cancel
                        </button>

                        <h4>Amendment history</h4>

                        {audit
                            .filter(a => key(a) === key(edit))
                            .sort((a, b) => b.id - a.id)
                            .map(a => (

                                <div
                                    key={a.id}
                                    style={{
                                        borderTop: '1px solid #334155',
                                        padding: '12px 0',
                                        fontSize: 12
                                    }}
                                >

                                    <p>{local(a.amended_at)}</p>

                                    <p>
                                        {local(a.corrected_in)}
                                        {' — '}
                                        {local(a.corrected_out)}
                                    </p>

                                    <p>{a.reason}</p>
                                    <p>{a.evidence}</p>

                                    <small>
                                        Amended by: {a.amended_by}
                                    </small>

                                </div>

                            ))}

                    </div>

                </div>

            )}

        </section>

    );
}
