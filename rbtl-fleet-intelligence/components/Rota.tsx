'use client';
import {useEffect,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
export const londonToday=()=>{const p=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());return ['year','month','day'].map(k=>p.find(x=>x.type===k)?.value).join('-')};
export function shiftDate(s:string,n:number){const d=new Date(s+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10)}
function sunday(s:string){return shiftDate(s,-new Date(s+'T12:00:00Z').getUTCDay())}
// Amazon week numbers: weeks run Sunday to Saturday and are numbered like ISO weeks (so 27 Dec 2026 is Week 53 and 3 Jan 2027 is Week 1).
export function weekNumber(s:string){const d=new Date(shiftDate(s,1)+'T12:00:00Z');d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7)+3);const j=new Date(Date.UTC(d.getUTCFullYear(),0,4,12));j.setUTCDate(j.getUTCDate()-((j.getUTCDay()+6)%7)+3);return 1+Math.round((d.getTime()-j.getTime())/604800000)}
export default function Rota({db}:{db:SupabaseClient}){
 const [start,S]=useState(()=>sunday(londonToday())),[drivers,D]=useState<any[]>([]),[rows,R]=useState<any[]>([]),[error,E]=useState(''),[busy,B]=useState(false),[search,Q]=useState(''),[av,setAv]=useState<Record<string,boolean>>({});
 const days=Array.from({length:35},(_,i)=>shiftDate(start,i));
 useEffect(()=>{let live=true;B(true);Promise.all([db.from('ops_drivers').select('*').eq('active',true).order('driver_name'),db.from('ops_rota').select('*').gte('rota_date',start).lte('rota_date',shiftDate(start,34)).range(0,9999),db.from('driver_availability').select('driver_id,work_date,available').gte('work_date',start).lte('work_date',shiftDate(start,34)).range(0,9999)]).then(([a,b,c])=>{if(!live)return;E(a.error?.message||b.error?.message||'');D(a.data||[]);R(b.data||[]);const m:Record<string,boolean>={};for(const x of c.data||[])m[String(x.driver_id)+'|'+String(x.work_date)]=!!x.available;setAv(m);B(false)});return()=>{live=false}},[db,start]);
 async function save(id:string,date:string,status:string){B(true);const {data,error}=await db.from('ops_rota').upsert({driver_id:id,rota_date:date,status},{onConflict:'driver_id,rota_date'}).select().single();if(error)E(error.message);else R(r=>[...r.filter(x=>x.driver_id!==id||x.rota_date!==date),data]);B(false)}
 const status=(id:string,date:string)=>rows.find(r=>r.driver_id===id&&r.rota_date===date)?.status||'OFF';
 const visible=drivers.filter(p=>p.driver_name.toLowerCase().includes(search.toLowerCase()));
 async function download(){const XLSX=await import('xlsx');const t=(d:string)=>new Date(d+'T12:00Z').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});const aoa:(string|number)[][]=[['Week',...days.map((d,i)=>i%7===0?'Week '+weekNumber(d):'')],['Driver',...days.map(t)],...visible.map(p=>[p.driver_name as string,...days.map(d=>status(p.id,d))]),['Daily capacity',...days.map(d=>drivers.filter(p=>status(p.id,d)==='IN').length)]];const ws=XLSX.utils.aoa_to_sheet(aoa);ws['!cols']=[{wch:30},...days.map(()=>({wch:11}))];const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Rota');XLSX.writeFile(wb,`rota-from-${start}.xlsx`)}
 return <section className="compact-rota">
 <style>{`
 .compact-rota{background:#111c2c;border:1px solid #ffffff14;border-radius:14px;padding:14px;min-width:0;color:#e2e8f0}
 .compact-rota .rota-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px}
 .compact-rota .rota-tools button,.compact-rota .rota-tools input{background:#1c2b40;border:1px solid #ffffff20;color:#e2e8f0;border-radius:7px;padding:7px 10px;font-size:12px;min-height:32px;width:auto}
 .compact-rota .rota-scroll{overflow:auto;max-height:70vh;border:1px solid #ffffff12;border-radius:8px}
 .compact-rota table{border-collapse:separate;border-spacing:0;width:max-content;min-width:0;table-layout:fixed;font-size:11px;white-space:nowrap}
 .compact-rota th,.compact-rota td{padding:0!important;height:30px;border-bottom:1px solid #ffffff0d;border-right:1px solid #ffffff0d;text-align:center;min-width:46px;width:46px;max-width:46px;background:#111c2c}
 .compact-rota thead th{position:sticky;top:0;z-index:3;background:#203047;height:44px;line-height:15px;letter-spacing:0;font-size:10px}
 .compact-rota .driver-col{position:sticky;left:0;z-index:2;background:#19263a;text-align:left;padding:0 10px!important;width:190px;min-width:190px;max-width:190px;overflow:hidden;text-overflow:ellipsis}
 .compact-rota thead tr.week-groups th{top:0;height:27px;background:#30435d;max-width:none;width:auto;min-width:0;border-right:1px solid #ffffff0d}
 .compact-rota thead tr.day-head th{top:27px}
 .compact-rota .week-start{box-shadow:inset 2px 0 0 #64748b}
 .compact-rota thead .driver-col,.compact-rota tfoot .driver-col{z-index:5}
 .compact-rota .weekend{background:#24364e}
 .compact-rota select{appearance:none;text-align:center;cursor:pointer;border:0;border-radius:3px;width:38px;min-width:0;height:23px;min-height:0;padding:0!important;font-size:10px;font-weight:700;color:#cbd5e1;background:#263449;box-shadow:none}
 .compact-rota select[data-status="IN"]{background:#174b38;color:#8de7b5}.compact-rota select[data-status="CX"]{background:#632b38;color:#ffb0b7}
 .compact-rota tfoot th{position:sticky;bottom:0;background:#203047;z-index:3;color:#9fe5bf;font-weight:700}
 .compact-rota td.av-yes{background-image:linear-gradient(#22c55e,#22c55e);background-size:100% 3px;background-repeat:no-repeat;background-position:bottom}.compact-rota td.av-no{background-image:linear-gradient(#ef4444,#ef4444);background-size:100% 3px;background-repeat:no-repeat;background-position:bottom}
 .compact-rota tr:hover td{filter:brightness(1.08)}
 `}</style>
 <div className="rota-tools"><strong style={{marginRight:8}}>5-week rota</strong><button disabled={busy} onClick={()=>S(shiftDate(start,-7))}>‹</button><input aria-label="Start date" disabled={busy} type="date" value={start} onChange={e=>e.target.value&&S(sunday(e.target.value))}/><button disabled={busy} onClick={()=>S(sunday(londonToday()))}>Today</button><button disabled={busy} onClick={()=>S(shiftDate(start,7))}>›</button><input aria-label="Search drivers" placeholder="Search drivers…" value={search} onChange={e=>Q(e.target.value)}/><button disabled={busy||!visible.length} onClick={()=>void download()} title="Download these 5 weeks as an Excel file">Download</button><span style={{marginLeft:'auto',fontSize:11,color:error?'#fca5a5':'#94a3b8'}}>{error||(busy?'Loading / saving…':'Auto-save · '+drivers.length+' drivers')}</span></div>
 <div className="rota-scroll"><table><thead><tr className="week-groups"><th className="driver-col">Week</th>{Array.from({length:5},(_,i)=>{const d=shiftDate(start,i*7);return <th key={d} colSpan={7} className="week-start">Week {weekNumber(d)}</th>})}</tr><tr className="day-head"><th className="driver-col">Driver</th>{days.map(d=>{const date=new Date(d+'T12:00Z');return <th key={d} className={date.getUTCDay()===0?'weekend week-start':date.getUTCDay()===6?'weekend':''}><div>{date.toLocaleDateString('en-GB',{weekday:'short',timeZone:'UTC'})}</div><div>{date.toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'})}</div></th>})}</tr></thead><tbody>{visible.map(p=><tr key={p.id}><td className="driver-col" title={p.driver_name}>{p.driver_name}</td>{days.map(d=><td key={d} title={av[String(p.id)+'|'+d]===undefined?undefined:av[String(p.id)+'|'+d]?'Said available':'Said not available'} className={(new Date(d+'T12:00Z').getUTCDay()===0?'week-start':'')+(av[String(p.id)+'|'+d]===undefined?'':av[String(p.id)+'|'+d]?' av-yes':' av-no')}><select aria-label={p.driver_name+' '+d} disabled={busy} value={status(p.id,d)} data-status={status(p.id,d)} onChange={e=>void save(p.id,d,e.target.value)}>{['IN','OFF','CX'].map(s=><option key={s}>{s}</option>)}</select></td>)}</tr>)}</tbody><tfoot><tr><th className="driver-col">Daily capacity</th>{days.map(d=><th key={d} className={new Date(d+'T12:00Z').getUTCDay()===0?'week-start':''}>{drivers.filter(p=>status(p.id,d)==='IN').length}</th>)}</tr></tfoot></table></div>
 <div style={{fontSize:11,color:'#94a3b8',marginTop:10}}>IN = Available · OFF = Unavailable · CX = Cancelled · Capacity includes all active drivers · Green line = driver said they can work · Red line = driver said they cannot</div>
 </section>
}
