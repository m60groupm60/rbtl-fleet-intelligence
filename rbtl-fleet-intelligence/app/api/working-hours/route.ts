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
 const rows=body.map(r=>{if(typeof r.driver_id!=='string'||!r.driver_id||typeof r.reservation_id!=='string'||!r.reservation_id||typeof r.driver_name!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(r.work_date)||!Number.isInteger(r.scheduled_minutes)||r.scheduled_minutes<0) throw Error('Invalid row');
 const stamp=(v:unknown)=>v==null?null:new Date(Number(v)).toISOString();
 return {driver_id:r.driver_id,reservation_id:r.reservation_id,driver_name:r.driver_name,work_date:r.work_date,scheduled_minutes:r.scheduled_minutes,clock_in:stamp(r.clock_in),clock_out:stamp(r.clock_out),synced_at:new Date().toISOString()};});
 const db=createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false}});
 const {error}=await db.from('working_hours').upsert(rows,{onConflict:'driver_id,work_date,reservation_id'}); if(error) throw error;
 return NextResponse.json({saved:rows.length});
 }catch(e){console.error('Working hours sync failed',e);return NextResponse.json({error:'Sync failed'},{status:400});}
}
