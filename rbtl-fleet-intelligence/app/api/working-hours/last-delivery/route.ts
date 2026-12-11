
import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { timingSafeEqual } from 'node:crypto';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {

    const secret = process.env.RBTL_WORKING_HOURS_TOKEN;

    const token =
        req.headers.get('authorization')
            ?.replace(/^Bearer /, '') || '';

    if (
        !secret ||
        Buffer.byteLength(secret) !== Buffer.byteLength(token) ||
        !timingSafeEqual(
            Buffer.from(secret),
            Buffer.from(token)
        )
    ) {
        return NextResponse.json(
            { error: 'Unauthorized' },
            { status: 401 }
        );
    }

    try {

        const body = await req.json();

        if (
            !Array.isArray(body) ||
            body.length > 5000
        ) {
            throw Error('Invalid batch');
        }

        const records = new Map<string, {
            driver_id: string;
            work_date: string;
            last_delivery: string;
            route_codes: string[];
            synced_at: string;
        }>();

        const ukDate = (d: Date) =>
            new Intl.DateTimeFormat('sv-SE', {
                timeZone: 'Europe/London'
            }).format(d);

        for (const r of body) {

            if (
                typeof r.driver_id !== 'string' ||
                !r.driver_id.trim() ||
                typeof r.work_date !== 'string' ||
                !/^\d{4}-\d{2}-\d{2}$/.test(r.work_date) ||
                typeof r.last_delivery !== 'number' ||
                !Number.isFinite(r.last_delivery) ||
                !Array.isArray(r.route_codes) ||
                !r.route_codes.every(
                    (code: unknown) => typeof code === 'string'
                )
            ) {
                throw Error('Invalid delivery record');
            }

            const stamp = r.last_delivery;

            if (
                stamp <= 0 ||
                stamp > Date.now() ||
                ukDate(new Date(stamp)) !== r.work_date
            ) {
                throw Error('Invalid delivery timestamp');
            }

            const key = JSON.stringify([
                r.driver_id,
                r.work_date
            ]);

            const existing = records.get(key);

            const routes = [
                ...new Set<string>([
                    ...(existing?.route_codes || []),
                    ...r.route_codes
                ])
            ];

            if (
                !existing ||
                stamp > Date.parse(existing.last_delivery)
            ) {

                records.set(key, {
                    driver_id: r.driver_id,
                    work_date: r.work_date,
                    last_delivery:
                        new Date(stamp).toISOString(),
                    route_codes: routes,
                    synced_at:
                        new Date().toISOString()
                });

            } else {

                existing.route_codes = routes;

            }
        }

        const rows = [...records.values()];

        const db = createClient(
            process.env.NEXT_PUBLIC_SUPABASE_URL!,
            process.env.SUPABASE_SERVICE_ROLE_KEY!,
            {
                auth: {
                    persistSession: false
                }
            }
        );

        let saved = 0;

        for (const row of rows) {

            const { error: insertError } = await db
                .from('working_hours_last_delivery')
                .upsert(row, {
                    onConflict: 'driver_id,work_date',
                    ignoreDuplicates: true
                });

            if (insertError) throw insertError;

            // Only replace an existing delivery time
            // when the incoming timestamp is later.

            const { error: updateError } = await db
                .from('working_hours_last_delivery')
                .update({
                    last_delivery: row.last_delivery,
                    route_codes: row.route_codes,
                    synced_at: row.synced_at
                })
                .eq('driver_id', row.driver_id)
                .eq('work_date', row.work_date)
                .lt('last_delivery', row.last_delivery);

            if (updateError) throw updateError;

            saved++;
        }

        return NextResponse.json({
            success: true,
            saved
        });

    } catch (e) {

        console.error(
            'Last delivery sync failed',
            e
        );

        return NextResponse.json(
            { error: 'Last delivery sync failed' },
            { status: 400 }
        );
    }
}
