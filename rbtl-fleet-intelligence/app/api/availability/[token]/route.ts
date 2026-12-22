import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function admin() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Server configuration missing');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

const NO_STORE = { 'Cache-Control': 'private, no-store' };
const bad = (error: string, status: number) => NextResponse.json({ error }, { status, headers: NO_STORE });
const validToken = (t: string) => /^[a-f0-9]{64}$/.test(t);

function monthDays(month: string): string[] {
  const [y, m] = month.split('-').map(Number);
  const n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: n }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

function londonMonth(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date()).slice(0, 7);
}

async function load(db: ReturnType<typeof admin>, token: string) {
  const { data: req } = await db
    .from('availability_requests')
    .select('id,driver_id,month,submitted_at')
    .eq('token', token)
    .maybeSingle();
  if (!req) return null;
  const { data: driver } = await db.from('ops_drivers').select('driver_name').eq('id', req.driver_id).maybeSingle();
  return { req, name: String(driver?.driver_name || '').trim() };
}

export async function GET(_request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    if (!validToken(token)) return bad('This link is not valid.', 404);
    const db = admin();
    const found = await load(db, token);
    if (!found) return bad('This link is not valid.', 404);
    const days = monthDays(found.req.month);
    const { data: rows } = await db
      .from('driver_availability')
      .select('work_date,available')
      .eq('driver_id', found.req.driver_id)
      .gte('work_date', days[0])
      .lte('work_date', days[days.length - 1]);
    return NextResponse.json(
      {
        name: found.name.split(' ')[0] || 'Driver',
        month: found.req.month,
        submitted: !!found.req.submitted_at,
        available: (rows || []).filter(r => r.available).map(r => String(r.work_date)),
        expired: found.req.month < londonMonth(),
      },
      { headers: NO_STORE }
    );
  } catch (e) {
    console.error('Availability GET failed', e);
    return bad('Something went wrong. Please try again.', 500);
  }
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  try {
    const { token } = await params;
    if (!validToken(token)) return bad('This link is not valid.', 404);
    const body = await request.json().catch(() => null);
    if (!body || !Array.isArray(body.days)) return bad('Invalid request.', 400);

    const db = admin();
    const found = await load(db, token);
    if (!found) return bad('This link is not valid.', 404);
    if (found.req.month < londonMonth()) return bad('This month has already passed. Please contact a manager.', 410);

    const all = monthDays(found.req.month);
    const allowed = new Set(all);
    const picked = new Set<string>();
    for (const d of body.days) {
      if (typeof d !== 'string' || !allowed.has(d)) return bad('Invalid day selected.', 400);
      picked.add(d);
    }

    // Claim the submission first. Only one submission can ever win, so it cannot be changed afterwards.
    const { data: claimed, error: claimError } = await db
      .from('availability_requests')
      .update({ submitted_at: new Date().toISOString() })
      .eq('id', found.req.id)
      .is('submitted_at', null)
      .select('id');
    if (claimError) throw claimError;
    if (!claimed?.length) return bad('You have already submitted. Please contact a manager to change it.', 409);

    const now = new Date().toISOString();
    const { error } = await db.from('driver_availability').upsert(
      all.map(d => ({ driver_id: found.req.driver_id, work_date: d, available: picked.has(d), updated_at: now, updated_by: 'driver' })),
      { onConflict: 'driver_id,work_date' }
    );
    if (error) {
      // Give the driver another go if saving failed.
      await db.from('availability_requests').update({ submitted_at: null }).eq('id', found.req.id);
      throw error;
    }

    // Fill the rota from the answers: available -> IN, not available -> OFF. Cancelled (CX) days are never touched.
    let rotaFilled = true;
    try {
      const { data: existing, error: rotaReadError } = await db
        .from('ops_rota')
        .select('rota_date,status')
        .eq('driver_id', found.req.driver_id)
        .gte('rota_date', all[0])
        .lte('rota_date', all[all.length - 1]);
      if (rotaReadError) throw rotaReadError;
      const cancelled = new Set((existing || []).filter(r => r.status === 'CX').map(r => String(r.rota_date)));
      const rotaRows = all.filter(d => !cancelled.has(d)).map(d => ({ driver_id: found.req.driver_id, rota_date: d, status: picked.has(d) ? 'IN' : 'OFF' }));
      const { error: rotaError } = await db.from('ops_rota').upsert(rotaRows, { onConflict: 'driver_id,rota_date' });
      if (rotaError) throw rotaError;
    } catch (rotaProblem) {
      rotaFilled = false;
      console.error('Availability saved but rota update failed', rotaProblem);
    }
    return NextResponse.json({ success: true, days: picked.size, rotaFilled }, { headers: NO_STORE });
  } catch (e) {
    console.error('Availability POST failed', e);
    return bad('Something went wrong. Please try again.', 500);
  }
}
