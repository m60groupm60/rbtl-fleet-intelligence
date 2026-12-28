'use client';
import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import DriverManagement from './DriverManagement';
import DriverRoster from './DriverRoster';

// One "Driver Status" page: Driver Details (view and edit drivers) and Amazon Roster (compare Amazon's records with the hub).
export default function DriverStatus({ db }: { db: SupabaseClient }) {
  const [view, setView] = useState<'details' | 'roster'>('details');
  const [focus, setFocus] = useState('');
  const tab = (k: 'details' | 'roster', label: string) => <button key={k} onClick={() => setView(k)} style={{ border: 0, background: view === k ? '#ffffff1f' : 'transparent', color: view === k ? '#fff' : '#94a3b8', padding: '7px 16px', borderRadius: 999, cursor: 'pointer', font: 'inherit', fontSize: 14 }}>{label}</button>;
  return <section>
    <div style={{ display: 'flex', gap: 6, margin: '0 0 14px' }}>{tab('details', 'Driver Details')}{tab('roster', 'Amazon Roster')}</div>
    <div style={{ display: view === 'details' ? 'block' : 'none' }}><DriverManagement db={db} focus={focus} /></div>
    {view === 'roster' && <DriverRoster db={db} go={(_t, f) => { setFocus(f || ''); setView('details'); }} />}
  </section>;
}
