'use client';
import {useCallback,useEffect,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {shiftDate,londonToday} from './Rota';

export const sundayOf=(s:string)=>shiftDate(s,-new Date(s+'T12:00:00Z').getUTCDay());
export function weekNo(s:string){const y=new Date(shiftDate(s,3)+'T12:00:00Z').getUTCFullYear();const first=sundayOf(`${y}-01-04`);return 1+Math.round((Date.parse(s)-Date.parse(first))/604800000)}
export const dayLabel=(d:string)=>new Date(d+'T12:00Z').toLocaleDateString('en-GB',{weekday:'short',day:'2-digit',timeZone:'UTC'}).replace(/^(\w+) (\d+)$/,'$1 $2');
export const rangeLabel=(start:string)=>{const f=(d:string)=>new Date(d+'T12:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});return f(start)+' – '+new Date(shiftDate(start,6)+'T12:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'})};

export type Day={date:string;target:number|null;ecp:number|null;rota:number;vans:number;notes:string};
export type Unavail={registration:string;status:'VOR'|'Not insured';reason:string};
export type Change={id:number;changed_at:string;plan_date:string;field:string;old_value:string|null;new_value:string|null};
export type CapData={days:Day[];fleetTotal:number;vor:number;uninsured:number;available:number;unavailable:Unavail[];spare:number|null;weekNotes:string;history:Change[];refDate:string};

export const sums=(days:Day[])=>{
 const target=days.reduce((n,d)=>n+(d.target??0),0),ecp=days.reduce((n,d)=>n+(d.ecp??0),0);
 const driverShort=days.reduce((n,d)=>n+(d.ecp==null?0:Math.max(0,d.ecp-d.rota)),0);
 const vanShort=days.reduce((n,d)=>Math.max(n,d.ecp==null?0:d.ecp-d.vans),0);
 const spareMin=days.filter(d=>d.ecp!=null).reduce<number|null>((m,d)=>{const s=d.rota-(d.ecp as number);return m==null?s:Math.min(m,s)},null);
 return {target,ecp,driverShort,vanShort:Math.max(0,vanShort),spareMin};
};

export function useCapacity(db:SupabaseClient,start:string){
 const [data,setData]=useState<CapData|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 const load=useCallback(async(silent?:boolean)=>{
  if(!silent)setLoading(true);setError('');
  try{
   const end=shiftDate(start,6);
   const [dr,ro,fl,hi,rp,cp,cw,ch]=await Promise.all([
    db.from('ops_drivers').select('id').eq('active',true).range(0,4999),
    db.from('ops_rota').select('driver_id,rota_date,status').gte('rota_date',start).lte('rota_date',end).range(0,9999),
    db.from('ops_fleet').select('registration,active'),
    db.from('ops_fleet_status_history').select('registration,effective_date,insured,vor,notes').order('effective_date',{ascending:false}),
    db.from('ops_vehicle_repairs').select('registration,fault,status,reported_date').neq('status','Completed').order('reported_date',{ascending:false}),
    db.from('capacity_plan').select('*').gte('plan_date',start).lte('plan_date',end),
    db.from('capacity_week').select('*').eq('week_start',start).maybeSingle(),
    db.from('capacity_history').select('id,changed_at,plan_date,field,old_value,new_value').gte('plan_date',start).lte('plan_date',end).order('changed_at',{ascending:false}).limit(60)]);
   for(const r of [dr,ro,fl,hi,rp,cp,cw,ch])if(r.error)throw r.error;
   const active=new Set((dr.data||[]).map((x:any)=>String(x.id)));
   const fleet=(fl.data||[]).filter((f:any)=>f.active);
   const hist:any[]=hi.data||[];
   const at=(reg:string,date:string)=>hist.find(h=>h.registration===reg&&h.effective_date<=date);
   const plans:Record<string,any>={};for(const p of cp.data||[])plans[p.plan_date]=p;
   const days:Day[]=Array.from({length:7},(_,i)=>{const date=shiftDate(start,i);const p=plans[date];
    return {date,target:p?.route_target??null,ecp:p?.ecp??null,notes:p?.notes||'',
     rota:(ro.data||[]).filter((r:any)=>r.rota_date===date&&r.status==='IN'&&active.has(String(r.driver_id))).length,
     vans:fleet.filter((f:any)=>!at(f.registration,date)?.vor).length}});
   const today=londonToday();const refDate=today>=start&&today<=end?today:start;
   const repairs:any[]=rp.data||[];
   const un:Unavail[]=[];
   for(const f of fleet){const h=at(f.registration,refDate);const fault=repairs.find(r=>r.registration===f.registration)?.fault||'';
    if(h?.vor)un.push({registration:f.registration,status:'VOR',reason:h.notes||fault});
    else if(h&&!h.insured)un.push({registration:f.registration,status:'Not insured',reason:h.notes||''});
    else if(!h)un.push({registration:f.registration,status:'Not insured',reason:''});}
   un.sort((a,b)=>(a.status===b.status?a.registration.localeCompare(b.registration):a.status==='VOR'?-1:1));
   const vor=un.filter(u=>u.status==='VOR').length;
   setData({days,fleetTotal:fleet.length,vor,uninsured:un.length-vor,available:fleet.length-vor,unavailable:un,spare:cw.data?.spare_driver_target??null,weekNotes:cw.data?.notes||'',history:(ch.data||[]) as Change[],refDate});
  }catch(e:any){const m=String(e?.message||e);setError(/capacity_/.test(m)&&/(exist|schema cache|relation)/i.test(m)?'The capacity tables are not set up yet. Run SQL file 21_capacity_planning in Supabase, then refresh.':m)}
  finally{setLoading(false)}
 },[db,start]);
 useEffect(()=>{void load()},[load]);
 return {data,error,loading,reload:load};
}

export function WeekBar({start,setStart,loading,right}:{start:string;setStart:(s:string)=>void;loading:boolean;right?:React.ReactNode}){
 return <div className="cap-bar"><button disabled={loading} onClick={()=>setStart(shiftDate(start,-7))}>‹</button><input aria-label="Week starting" type="date" value={start} onChange={e=>e.target.value&&setStart(sundayOf(e.target.value))}/><button disabled={loading} onClick={()=>setStart(shiftDate(start,7))}>›</button><button disabled={loading} onClick={()=>setStart(sundayOf(londonToday()))}>This week</button><strong style={{marginLeft:8}}>{rangeLabel(start)}</strong><span style={{color:'#94a3b8',fontSize:12}}>Week {weekNo(start)}</span><span style={{marginLeft:'auto'}}>{right}</span></div>
}
export const Pm=({n}:{n:number|null})=>n==null?<span className="pm none">—</span>:<span className={'pm '+(n>0?'pos':n<0?'neg':'zero')}>{n>0?'+'+n:n}</span>;
export const capCss=`
.cap{color:#e2e8f0;display:grid;gap:14px}
.cap button,.cap input,.cap textarea{background:#1c2b40;border:1px solid #ffffff22;color:#e2e8f0;border-radius:8px;padding:7px 10px;font-size:13px;font-family:inherit}
.cap button{cursor:pointer}.cap button:disabled{opacity:.5;cursor:default}
.cap-bar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.cap .cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(210px,1fr));gap:12px}
.cap .card{border:1px solid #ffffff18;border-radius:12px;padding:14px 16px;background:#111c2c}
.cap .card small{color:#94a3b8;display:block;font-size:12px}.cap .card b{display:block;font-size:30px;margin:6px 0 2px}.cap .card span{color:#94a3b8;font-size:12px}
.cap .card.blue{background:#12233a;border-color:#2b4a73}.cap .card.red{background:#2b1620;border-color:#6a2b3a}.cap .card.red b{color:#fca5a5}.cap .card.green b{color:#86efac}
.cap .panel2{background:#111c2c;border:1px solid #ffffff14;border-radius:14px;padding:16px;overflow:auto}
.cap h3{margin:0 0 12px;font-size:17px}
.cap table{width:100%;border-collapse:collapse;font-size:13px}
.cap th{color:#94a3b8;font-weight:500;font-size:11px;text-align:center;padding:6px;letter-spacing:.03em}
.cap td{padding:7px 6px;text-align:center;border-top:1px solid #ffffff0d}
.cap td:first-child,.cap th:first-child{text-align:left}
.cap .grp{border-radius:6px;background:#1d2b44;color:#a9b9d6}
.cap .pm{display:inline-block;min-width:44px;padding:4px 8px;border-radius:6px;font-weight:600;font-size:12px}
.cap .pm.pos{background:#174b38;color:#8de7b5}.cap .pm.neg{background:#632b38;color:#ffb0b7}.cap .pm.zero{background:#4d4020;color:#f6d77a}.cap .pm.none{color:#64748b}
.cap td input[type=number]{width:64px;text-align:center;padding:5px}
.cap td input.note{width:100%;min-width:140px;text-align:left}
.cap .tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:10px}
.cap .tile{border-radius:10px;padding:10px 12px;background:#1a2638}.cap .tile small{color:#94a3b8;font-size:12px}.cap .tile b{display:block;font-size:24px}
.cap .tile.g{background:#143325}.cap .tile.g b{color:#86efac}.cap .tile.r{background:#33181f}.cap .tile.r b{color:#fca5a5}.cap .tile.y{background:#3a3018}.cap .tile.y b{color:#fcd34d}
.cap .tag{padding:3px 9px;border-radius:6px;font-size:11px;font-weight:600}.cap .tag.VOR{background:#632b38;color:#ffb0b7}.cap .tag.NI{background:#4d4020;color:#f6d77a}
.cap .err{color:#fca5a5}.cap .muted{color:#94a3b8;font-size:12px}
`;
