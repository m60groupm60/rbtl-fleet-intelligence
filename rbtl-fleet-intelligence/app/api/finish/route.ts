import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { timingSafeEqual } from 'node:crypto';
export const runtime='nodejs';
export async function POST(req:NextRequest){
 const secret=process.env.RBTL_WORKING_HOURS_TOKEN;
 const token=req.headers.get('authorization')?.replace(/^Bearer /,'')||'';
 if(!secret || Buffer.byteLength(secret)!==Buffer.byteLength(token)||!timingSafeEqual(Buffer.from(secret),Buffer.from(token))) return NextResponse.json({error:'Unauthorized'},{status:401});
 try{
 const body=await req.json(); if(!Array.isArray(body)||body.length>5000) throw Error('Invalid batch');
 const rows=body.map(r=>{if(typeof r.driver_id!=='string'||!r.driver_id||!/^\d{4}-\d{2}-\d{2}$/.test(r.work_date)||!Array.isArray(r.route_codes)||!r.route_codes.every((x:unknown)=>typeof x==='string')||!Number.isFinite(r.last_event))throw Error('Invalid row'); return {driver_id:r.driver_id,work_date:r.work_date,last_event:new Date(r.last_event).toISOString(),route_codes:r.route_codes,synced_at:new Date().toISOString()};});
 const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false}});
 const {error}=await db.from('working_hours_finish_evidence').upsert(rows,{onConflict:'driver_id,work_date'});if(error)throw error;
 return NextResponse.json({saved:rows.length});
 }catch(e){console.error('Finish evidence sync failed',e);return NextResponse.json({error:'Sync failed'},{status:400});}
}
