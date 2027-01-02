'use client';
import { useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

export type Status = 'active' | 'inactive' | 'offboarded';
export type Driver = {
  id: string; driver_name: string; nickname?: string | null; email: string | null; transporter_id: string | null; mobile_number: string | null;
  notes: string | null; active: boolean; status?: string | null; deactivated_at?: string | null; deactivation_reason?: string | null; follow_amazon?: boolean | null; is_management?: boolean | null;
};
export const COLS = 'id,driver_name,email,transporter_id,mobile_number,notes,active';
export const NEW_COLS = ',nickname,status,deactivated_at,deactivation_reason,follow_amazon,is_management';
export function phone(raw: string) {
  let n = (raw || '').trim().replace(/[\s().-]/g, '');
  if (n.startsWith('00')) n = '+' + n.slice(2);
  if (/^07\d{9}$/.test(n)) n = '+44' + n.slice(1);
  if (/^447\d{9}$/.test(n)) n = '+' + n;
  return n;
}
export const valid = (n: string) => /^\+[1-9]\d{7,14}$/.test(n) && (!n.startsWith('+44') || /^\+447\d{9}$/.test(n));
export const stOf = (d: Driver): Status => (d.active ? 'active' : d.status === 'offboarded' ? 'offboarded' : 'inactive');
export const COLOR: Record<Status, string> = { active: '#4ade80', inactive: '#fbbf24', offboarded: '#f87171' };
export const LABEL: Record<Status, string> = { active: 'Active', inactive: 'Inactive', offboarded: 'Offboarded' };
const initials = (s: string) => s.trim().split(/\s+/).filter((_, i, a) => i === 0 || i === a.length - 1).map(t => t[0] || '').join('').toUpperCase();
type Form = { driver_name: string; nickname: string; email: string; transporter_id: string; mobile_number: string; notes: string; status: Status; reason: string; follow: boolean; mgmt: boolean };

// The one pop-up used to view, edit or add a driver (Driver Details and Amazon Roster both open it).
export default function DriverEditModal({ db, rows, hasNew, driver, prefill, top, onClose, onSaved }: {
  db: SupabaseClient; rows: Driver[]; hasNew: boolean; driver?: Driver | null; prefill?: { driver_name: string; email?: string | null; mobile_number?: string | null };
  top?: ReactNode; onClose: () => void; onSaved: (msg: string) => void;
}) {
  const [form, setForm] = useState<Form>(driver
    ? { driver_name: driver.driver_name, nickname: driver.nickname || '', email: driver.email || '', transporter_id: driver.transporter_id || '', mobile_number: driver.mobile_number || '', notes: driver.notes || '', status: stOf(driver), reason: driver.deactivation_reason || '', follow: driver.follow_amazon !== false, mgmt: !!driver.is_management }
    : { driver_name: prefill?.driver_name || '', nickname: '', email: prefill?.email || '', transporter_id: '', mobile_number: prefill?.mobile_number || '', notes: '', status: 'active', reason: '', follow: true, mgmt: false });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const id = driver?.id || 'new';
  const duplicate = (n: string) => !!n && rows.some(r => r.id !== id && phone(r.mobile_number || '') === n);

  async function save() {
    if (busy) return;
    setError('');
    const n = phone(form.mobile_number);
    if (!form.driver_name.trim()) { setError('Enter a driver name.'); return; }
    if (n && !valid(n)) { setError('Enter a valid mobile number, including country code if not UK.'); return; }
    if (duplicate(n)) { setError('This mobile number is already assigned to another driver.'); return; }
    const tid = form.transporter_id.trim();
    if (tid && rows.some(r => r.id !== id && r.transporter_id?.trim().toLowerCase() === tid.toLowerCase())) { setError('Transporter ID already exists.'); return; }
    setBusy(true);
    try {
      const isActive = form.status === 'active';
      const payload: Record<string, unknown> = { driver_name: form.driver_name.trim(), email: form.email.trim() || null, transporter_id: tid || null, mobile_number: n || null, notes: form.notes.trim() || null, active: isActive };
      if (hasNew) {
        payload.follow_amazon = form.follow;
        payload.is_management = form.mgmt;
        payload.nickname = form.nickname.trim() || null;
        payload.status = form.status;
        payload.deactivated_at = isActive ? null : (driver && !driver.active && driver.deactivated_at) || new Date().toISOString();
        payload.deactivation_reason = isActive ? null : form.reason.trim() || null;
      }
      const q = driver ? db.from('ops_drivers').update(payload).eq('id', driver.id) : db.from('ops_drivers').insert(payload);
      const { error: e } = await q.select('id').single();
      if (e) throw e;
      onSaved('Driver saved.');
    } catch (e) { setError(String((e as { message?: string })?.message || e)); setBusy(false); }
  }

  const set = (k: keyof Form) => (e: { target: { value: string } }) => setForm(f => ({ ...f, [k]: e.target.value }));
  return <div className="dem" role="dialog" aria-modal="true" onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
    <style>{`.dem{position:fixed;inset:0;z-index:1000;background:#000a;display:grid;place-items:center;padding:16px;overflow:auto}.dem .m{width:min(520px,100%);max-height:92vh;overflow:auto;background:#16233a;border:1px solid #334155;border-radius:16px;padding:20px;color:inherit}.dem .av{width:46px;height:46px;border-radius:50%;background:#243450;display:grid;place-items:center;font-weight:700}.dem .sub{color:#94a3b8;font-size:13px}.dem button{font:inherit;font-size:13px;cursor:pointer;border:1px solid #64748b;border-radius:8px;padding:7px 14px;background:transparent;color:inherit}.dem button:disabled{opacity:.5;cursor:not-allowed}.dem .x{border:0;font-size:16px}.dem .pri{background:#2563eb;border-color:#2563eb;color:#fff}.dem input:not([type=radio]),.dem textarea{box-sizing:border-box;width:100%;padding:9px 14px;border:1px solid #64748b;border-radius:999px;background:transparent;color:inherit;font:inherit}.dem textarea{border-radius:14px}.dem input[readonly]{opacity:.55}.dem label{display:flex;flex-direction:column;gap:6px;font-size:13px}.dem .f{display:grid;gap:14px;margin:16px 0;padding:16px 0;border-top:1px solid #334155;border-bottom:1px solid #334155}.dem .r{flex-direction:row;align-items:baseline;gap:10px;cursor:pointer}.dem .r input{width:auto;margin:0}.dem .r input[type=checkbox]{margin-top:3px}.dem .acts{display:flex;gap:8px;justify-content:flex-end;margin-top:18px}.dem .kv{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:14px;padding:12px;border:1px solid #334155;border-radius:12px;background:#ffffff08}.dem .kv small{display:block;color:#94a3b8;font-size:12px}`}</style>
    <div className="m">
      <div style={{ display: 'flex', gap: 14, alignItems: 'center' }}>
        <div className="av">{initials(form.driver_name) || '+'}</div>
        <div style={{ flex: 1 }}><b style={{ fontSize: 18 }}>{driver ? 'Edit driver' : 'Add driver'}</b><div className="sub">{form.driver_name}</div></div>
        <button className="x" aria-label="Close" onClick={onClose}>✕</button>
      </div>
      {top}
      {error && <p className="error" role="alert" style={{ marginTop: 12 }}>{error}</p>}
      <form onSubmit={e => { e.preventDefault(); void save(); }}>
        <div className="f">
          <label>Full name (Amazon)<input required readOnly={!!driver} value={form.driver_name} onChange={set('driver_name')} /></label>
          {hasNew && <label>Nickname / Display name<input value={form.nickname} onChange={set('nickname')} /></label>}
          <label>Mobile number<input type="tel" placeholder="Enter mobile number" value={form.mobile_number} onChange={set('mobile_number')} /></label>
          <label>Email address<input type="email" placeholder="Enter email address" value={form.email} onChange={set('email')} /></label>
          <label>Transporter ID<input value={form.transporter_id} onChange={set('transporter_id')} /></label>
          <label>Management notes<textarea rows={3} value={form.notes} onChange={set('notes')} /></label>
        </div>
        <div style={{ display: 'grid', gap: 10 }}>
          {hasNew && <label className="r"><input type="checkbox" checked={form.mgmt} onChange={e => setForm(f => ({ ...f, mgmt: e.target.checked }))} /><span>Management<br /><span className="sub">Shown in a separate section at the top of the Rota and left out of driver numbers.</span></span></label>}
          <b style={{ fontSize: 14 }}>Hub status</b>
          {([['active', 'Available for rota and daily operations'], ['inactive', 'Temporarily unavailable'], ['offboarded', 'No longer working for RBTL']] as [Status, string][]).filter(([k]) => hasNew || k !== 'offboarded').map(([k, d]) => <label key={k} className="r">
            <input type="radio" name="status" checked={form.status === k} onChange={() => setForm(f => ({ ...f, status: k }))} /><span style={{ color: COLOR[k], minWidth: 84 }}>{LABEL[k]}</span><span className="sub">{d}</span>
          </label>)}
          {hasNew && <label className="r"><input type="checkbox" checked={form.follow} onChange={e => setForm(f => ({ ...f, follow: e.target.checked }))} /><span>Follow Amazon status automatically<br /><span className="sub">{form.follow ? 'The hub status above is updated to match Amazon after each Amazon pull.' : 'Switched off: this driver keeps the status you set, whatever Amazon says.'}</span></span></label>}
          {form.status !== 'active' && hasNew && <input placeholder="Reason (optional)" value={form.reason} onChange={set('reason')} />}
          {!hasNew && <p className="sub" style={{ margin: 0 }}>Offboarded, nickname and the reason need the latest database update (supabase/16_driver_details.sql).</p>}
        </div>
        <div className="acts"><button type="button" disabled={busy} onClick={onClose}>Cancel</button><button className="pri" disabled={busy} type="submit">{busy ? 'Saving…' : 'Save changes'}</button></div>
      </form>
    </div>
  </div>;
}
