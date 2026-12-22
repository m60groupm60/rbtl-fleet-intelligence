'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';

type Info = { name: string; month: string; submitted: boolean; available: string[]; expired: boolean };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function AvailabilityPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token || '';
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!token) return;
    fetch('/api/availability/' + token, { cache: 'no-store' })
      .then(async r => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error || 'This link is not valid.');
        setInfo(j);
      })
      .catch(e => setError(e.message));
  }, [token]);

  const box: React.CSSProperties = { maxWidth: 460, margin: '0 auto', padding: 20, color: '#132b43', fontFamily: 'system-ui, Arial, sans-serif' };
  const card: React.CSSProperties = { background: '#fff', borderRadius: 16, padding: 20, boxShadow: '0 4px 24px #0003' };
  const page: React.CSSProperties = { minHeight: '100vh', background: '#0f2238', padding: '24px 12px' };

  if (error) return <div style={page}><div style={box}><div style={card}><h2 style={{ marginTop: 0 }}>RBTL</h2><p>{error}</p></div></div></div>;
  if (!info) return <div style={page}><div style={box}><div style={card}>Loading…</div></div></div>;

  const [y, m] = info.month.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const offset = (first + 6) % 7;
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const title = MONTHS[m - 1] + ' ' + y;
  const locked = info.submitted || done || info.expired;
  const shown = locked ? new Set(info.available) : picked;
  const cells: (number | null)[] = [...Array(offset).fill(null), ...Array.from({ length: count }, (_, i) => i + 1)];
  const dateOf = (d: number) => `${info.month}-${String(d).padStart(2, '0')}`;

  function toggle(d: number) {
    if (locked) return;
    setPicked(p => {
      const n = new Set(p);
      const k = dateOf(d);
      if (n.has(k)) n.delete(k); else n.add(k);
      return n;
    });
  }

  async function submit() {
    if (!info || busy || locked) return;
    if (!picked.size && !window.confirm('You have not selected any days. Submit as unavailable for the whole month?')) return;
    if (!window.confirm(`Submit ${picked.size} day${picked.size === 1 ? '' : 's'} for ${title}? You will not be able to change this afterwards.`)) return;
    setBusy(true);
    setError('');
    try {
      const r = await fetch('/api/availability/' + token, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ days: [...picked] }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error || 'Could not submit.');
      setInfo({ ...info, submitted: true, available: [...picked] });
      setDone(true);
    } catch (e) {
      alert((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={page}>
      <div style={box}>
        <div style={card}>
          <div style={{ fontWeight: 800, letterSpacing: 1, color: '#2463d6' }}>RBTL</div>
          <h2 style={{ margin: '6px 0 4px' }}>Hi {info.name}</h2>
          <p style={{ margin: '0 0 14px', color: '#4a6178' }}>
            {info.expired && !info.submitted ? `The window for ${title} has closed. Please contact a manager.`
              : locked ? `Thanks, your availability for ${title} has been submitted. To change it, please contact a manager.`
              : `Tap the days you can work in ${title}, then press Submit. You cannot change it once submitted.`}
          </p>
          <div style={{ fontWeight: 700, marginBottom: 8 }}>{title}</div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 6 }}>
            {WEEK.map(w => <div key={w} style={{ textAlign: 'center', fontSize: 12, color: '#6a849e', fontWeight: 700 }}>{w}</div>)}
            {cells.map((d, i) => d === null ? <div key={'e' + i} /> : (
              <button key={d} type="button" onClick={() => toggle(d)} disabled={locked}
                style={{ aspectRatio: '1', border: shown.has(dateOf(d)) ? '2px solid #1a8a53' : '1px solid #cbd7e3', borderRadius: 10, background: shown.has(dateOf(d)) ? '#d9f5e5' : '#f4f7fb', color: '#132b43', fontSize: 16, fontWeight: 700, cursor: locked ? 'default' : 'pointer' }}>
                {d}
              </button>
            ))}
          </div>
          {!locked && (
            <>
              <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                <button type="button" onClick={() => setPicked(new Set(Array.from({ length: count }, (_, i) => dateOf(i + 1))))} style={{ flex: 1, padding: 10, borderRadius: 8, border: '1px solid #cbd7e3', background: '#fff' }}>Select all</button>
                <button type="button" onClick={() => setPicked(new Set())} style={{ flex: 1, padding: 10, borderRadius: 8, border: '1px solid #cbd7e3', background: '#fff' }}>Clear</button>
              </div>
              <p style={{ margin: '12px 0 0', color: '#4a6178' }}>{picked.size} day{picked.size === 1 ? '' : 's'} selected</p>
              <button type="button" onClick={() => void submit()} disabled={busy} style={{ width: '100%', marginTop: 10, padding: 14, border: 0, borderRadius: 10, background: '#2463d6', color: '#fff', fontWeight: 800, fontSize: 16 }}>
                {busy ? 'Submitting…' : 'Submit'}
              </button>
            </>
          )}
          {locked && !info.expired && <p style={{ margin: '12px 0 0', color: '#1a8a53', fontWeight: 700 }}>{shown.size} day{shown.size === 1 ? '' : 's'} submitted</p>}
        </div>
      </div>
    </div>
  );
}
