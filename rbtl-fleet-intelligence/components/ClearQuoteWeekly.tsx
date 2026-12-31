'use client';
import {useEffect,useMemo,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {londonToday,shiftDate} from './Rota';
import {rangeLabel,sundayOf,weekNo} from './capacity-shared';

const key=(v:unknown)=>String(v??'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const txt=(v:unknown)=>v==null?'':String(v);
type Cell='done'|'out'|'na'|'future'|'nodata';
type Info={cell:Cell;driver:string;time:string;newDamage:boolean;existing:boolean;checklist:boolean};
const dow=['SUN','MON','TUE','WED','THU','FRI','SAT'];

export default function ClearQuoteWeekly({db}:{db:SupabaseClient}){
 const [start,setStart]=useState(()=>sundayOf(londonToday()));
 const [by,setBy]=useState<'vehicle'|'driver'>('vehicle'),[only,setOnly]=useState(false),[err,setErr]=useState(''),[loading,setLoading]=useState(true);
 const [cq,setCq]=useState<any[]>([]),[asg,setAsg]=useState<any[]>([]),[ovr,setOvr]=useState<any[]>([]),[dv,setDv]=useState<any[]>([]);
 const [sel,setSel]=useState<{id:string;date:string}|null>(null),[copied,setCopied]=useState('');
 const end=shiftDate(start,6),days=Array.from({length:7},(_,i)=>shiftDate(start,i)),today=londonToday();
 useEffect(()=>{let live=true;setLoading(true);setErr('');setSel(null);
  (async()=>{try{
   const [r,a,o,v]=await Promise.all([fetch(`/api/clearquote?from=${start}&to=${end}`,{cache:'no-store'}).then(x=>x.json()),
    db.from('driver_assignments').select('registration,assignment_date,driver_name').gte('assignment_date',start).lte('assignment_date',end).limit(5000),
    db.from('netradyne_driver_overrides').select('registration,assignment_date,driver_name').gte('assignment_date',start).lte('assignment_date',end).limit(5000),
    db.from('dvic_inspections').select('registration,inspection_date').gte('inspection_date',start).lte('inspection_date',end).limit(5000)]);
   if(!r.success)throw new Error(r.error||'Unable to load ClearQuote inspections');
   if(a.error)throw a.error;if(o.error)throw o.error;if(v.error)throw v.error;
   if(live){setCq(r.inspections||[]);setAsg(a.data||[]);setOvr(o.data||[]);setDv(v.data||[])}
  }catch(e:any){if(live)setErr(String(e?.message||e))}finally{if(live)setLoading(false)}})();
  return()=>{live=false}},[db,start,end]);

 const model=useMemo(()=>{
  const daysWithData=new Set(cq.map(r=>txt(r.inspection_date)));
  const checks=cq.filter(r=>txt(r.inspection_type).trim().toLowerCase()==='daily check');
  const regs=new Map<string,string>(); // key -> display
  const cells=new Map<string,Info>();   // key|date
  const driverOf=(k:string,d:string)=>{
   const o=ovr.find(x=>key(x.registration)===k&&txt(x.assignment_date)===d&&txt(x.driver_name).trim());
   if(o)return txt(o.driver_name).trim();
   const names=[...new Set(asg.filter(x=>key(x.registration)===k&&txt(x.assignment_date)===d).map(x=>txt(x.driver_name).trim()).filter(n=>n&&n.toUpperCase()!=='UNMAPPED'))];
   return names.join(', ');
  };
  for(const a of asg){const k=key(a.registration);if(k&&!regs.has(k))regs.set(k,txt(a.registration).toUpperCase())}
  for(const c of checks){const k=key(c.registration);if(k&&!regs.has(k))regs.set(k,txt(c.registration).toUpperCase())}
  for(const x of dv){const k=key(x.registration);if(k&&!regs.has(k))regs.set(k,txt(x.registration).toUpperCase())}
  for(const [k] of regs)for(const d of days){
   // required if the van is assigned that day, or an Amazon DVIC was done on it that day
   const assigned=asg.some(x=>key(x.registration)===k&&txt(x.assignment_date)===d)||dv.some(x=>key(x.registration)===k&&txt(x.inspection_date)===d);
   const mine=checks.filter(c=>key(c.registration)===k&&txt(c.inspection_date)===d);
   const done=mine.filter(c=>txt(c.status).toUpperCase()==='COMPLETED');
   const latest=[...(done.length?done:mine)].sort((a,b)=>txt(b.submitted_at||b.inspection_time).localeCompare(txt(a.submitted_at||a.inspection_time)))[0];
   let cell:Cell;
   if(!assigned)cell='na';else if(d>today)cell='future';else if(!daysWithData.has(d)&&d<today)cell='nodata';else cell=done.length?'done':'out';
   cells.set(k+'|'+d,{cell,driver:driverOf(k,d),time:txt(latest?.inspection_time),newDamage:mine.some(c=>c.new_damage===true),existing:mine.some(c=>c.existing_damage===true),checklist:mine.some(c=>c.checklist_alert===true)});
  }
  return {regs,cells};
 },[cq,asg,ovr,dv,days,today]);

 // rows: either vehicles, or drivers (a driver's day is "out" if any van they had that day is outstanding)
 type Row={id:string;label:string;sub?:string;byDay:Record<string,{cell:Cell;regs:string[];info?:Info}>;req:number;done:number};
 const rows:Row[]=useMemo(()=>{
  const out:Row[]=[];
  if(by==='vehicle'){
   for(const [k,label] of model.regs){const byDay:Row['byDay']={};let req=0,done=0;
    for(const d of days){const i=model.cells.get(k+'|'+d)!;byDay[d]={cell:i.cell,regs:[label],info:i};if(i.cell==='done'){req++;done++}else if(i.cell==='out')req++}
    if(days.some(d=>byDay[d].cell!=='na'))out.push({id:k,label,byDay,req,done})}
   out.sort((a,b)=>a.label.localeCompare(b.label));
  }else{
   const people=new Map<string,Row>();
   for(const [k,label] of model.regs)for(const d of days){const i=model.cells.get(k+'|'+d)!;if(i.cell==='na')continue;
    const names=i.driver?i.driver.split(', '):['Unassigned driver'];
    for(const n of names){const r=people.get(n)||{id:n,label:n,byDay:{},req:0,done:0};people.set(n,r);
     const cur=r.byDay[d];
     if(!cur)r.byDay[d]={cell:i.cell,regs:[label],info:i};
     else{cur.regs.push(label);const rank:Record<Cell,number>={out:3,nodata:2,future:1,done:0,na:-1};if(rank[i.cell]>rank[cur.cell]){cur.cell=i.cell;cur.info=i}}}}
   for(const r of people.values()){for(const d of days){const c=r.byDay[d];if(!c)r.byDay[d]={cell:'na',regs:[]};else if(c.cell==='done'){r.req++;r.done++}else if(c.cell==='out')r.req++}out.push(r)}
   out.sort((a,b)=>a.label.localeCompare(b.label));
  }
  return out;
 },[by,model,days]);
 const shown=rows.filter(r=>!only||days.some(d=>r.byDay[d]?.cell==='out'));
 const total=rows.reduce((n,r)=>n+r.req,0),done=rows.reduce((n,r)=>n+r.done,0);
 // totals must count vehicle-days, not driver-days
 let vReq=0,vDone=0;for(const [k] of model.regs)for(const d of days){const c=model.cells.get(k+'|'+d)!.cell;if(c==='done'){vReq++;vDone++}else if(c==='out')vReq++}
 const required=by==='vehicle'?total:vReq,completed=by==='vehicle'?done:vDone;
 const pct=(a:number,b:number)=>b?Math.round(100*a/b):null;
 const selRow=sel?rows.find(r=>r.id===sel.id):null,selCell=sel&&selRow?selRow.byDay[sel.date]:null;
 async function copyReminder(){
  if(!selCell||!sel)return;
  const who=(selCell.info?.driver||selRow?.label||'').split(', ')[0].split(' ')[0]||'there';
  const when=new Date(sel.date+'T12:00Z').toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'});
  const msg=`Hi ${who}, we don't have a completed ClearQuote check for ${selCell.regs.join(' / ')} on ${when}. Please make sure it is done on every route. Thanks.`;
  try{await navigator.clipboard.writeText(msg);setCopied('Reminder copied. Paste it into WhatsApp.')}catch{setCopied(msg)}
 }
 const sym:Record<Cell,string>={done:'✓',out:'✕',na:'–',future:'',nodata:'?'};
 const tip:Record<Cell,string>={done:'Completed',out:'Outstanding',na:'Not on the road',future:'Not yet',nodata:'No ClearQuote data synced for this day'};
 return <section className="cqw"><style>{`
 .cqw{display:grid;gap:14px;color:#e2e8f0}
 .cqw button,.cqw input{background:#1c2b40;border:1px solid #ffffff22;color:#e2e8f0;border-radius:8px;padding:7px 12px;font-size:13px;font-family:inherit;cursor:pointer}
 .cqw .bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
 .cqw .seg button{border-radius:0}.cqw .seg button:first-child{border-radius:8px 0 0 8px}.cqw .seg button:last-child{border-radius:0 8px 8px 0}.cqw .seg button.on{background:#3b5b8a;border-color:#5b7fb3}
 .cqw .cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}
 .cqw .card{background:#111c2c;border:1px solid #ffffff18;border-radius:12px;padding:12px 16px}.cqw .card small{color:#94a3b8;font-size:11px}.cqw .card b{display:block;font-size:28px;margin-top:4px}
 .cqw .panel2{background:#111c2c;border:1px solid #ffffff14;border-radius:14px;padding:16px;overflow:auto}
 .cqw table{width:100%;border-collapse:separate;border-spacing:4px 4px;font-size:12px}
 .cqw th{color:#94a3b8;font-weight:500;font-size:10px;letter-spacing:.04em}
 .cqw td.n{text-align:left;white-space:nowrap;padding-right:10px}
 .cqw .c{display:block;width:100%;min-width:56px;height:28px;border-radius:7px;text-align:center;line-height:28px;font-weight:700;border:0}
 .cqw .c.done{background:#1c3a2e;color:#86efac}.cqw .c.out{background:#5a2431;color:#fca5a5}.cqw .c.na{background:#1a2638;color:#4b5b73}.cqw .c.future{background:#141f2f;color:#334155}.cqw .c.nodata{background:#3a3018;color:#fcd34d}
 .cqw button.c{cursor:pointer;padding:0}.cqw button.c.sel{outline:2px solid #93c5fd}
 .cqw .pct{font-size:11px;text-align:right;white-space:nowrap}
 .cqw .muted{color:#94a3b8;font-size:12px}.cqw .err{color:#fca5a5}
 `}</style>
  <div className="bar"><button disabled={loading} onClick={()=>setStart(shiftDate(start,-7))}>‹</button><div><strong>Week {weekNo(start)}</strong><div className="muted">{rangeLabel(start)}</div></div><button disabled={loading} onClick={()=>setStart(shiftDate(start,7))}>›</button><button disabled={loading} onClick={()=>setStart(sundayOf(londonToday()))}>This week</button>
   <span className="seg" style={{marginLeft:'auto',display:'flex'}}><button className={by==='vehicle'?'on':''} onClick={()=>{setBy('vehicle');setSel(null)}}>Vehicle</button><button className={by==='driver'?'on':''} onClick={()=>{setBy('driver');setSel(null)}}>Driver</button></span>
   <label className="muted" style={{display:'flex',gap:6,alignItems:'center'}}><input type="checkbox" checked={only} onChange={e=>setOnly(e.target.checked)}/> Outstanding only</label></div>
  {err&&<div className="panel2 err">{err}</div>}
  <div className="cards"><div className="card"><small>REQUIRED</small><b>{required}</b></div><div className="card"><small>COMPLETED</small><b style={{color:'#86efac'}}>{completed}</b></div><div className="card"><small>OUTSTANDING</small><b style={{color:required-completed?'#fca5a5':'inherit'}}>{required-completed}</b></div><div className="card"><small>COMPLIANCE</small><b>{pct(completed,required)==null?'—':(100*completed/required).toFixed(1)+'%'}</b></div></div>
  <div className="panel2">
   <div className="bar" style={{marginBottom:8}}><strong>Weekly {by==='vehicle'?'vehicle':'driver'} checks</strong><span className="muted" style={{marginLeft:'auto'}}>{loading?'Loading…':'WK '+weekNo(start)}</span></div>
   <table><thead><tr><th style={{textAlign:'left'}}>{by==='vehicle'?'REG':'DRIVER'}</th>{days.map((d,i)=><th key={d}>{dow[i]}<div>{new Date(d+'T12:00Z').getUTCDate()}</div></th>)}<th>%</th></tr></thead><tbody>
    {shown.map(r=>{const p=pct(r.done,r.req);return <tr key={r.id}><td className="n"><b>{r.label}</b></td>{days.map(d=>{const c=r.byDay[d]||{cell:'na' as Cell,regs:[]};const clickable=c.cell==='done'||c.cell==='out';const isSel=sel?.id===r.id&&sel.date===d;
     return <td key={d}>{clickable?<button className={'c '+c.cell+(isSel?' sel':'')} title={tip[c.cell]+(by==='driver'&&c.regs.length?' · '+c.regs.join(', '):'')} onClick={()=>{setSel({id:r.id,date:d});setCopied('')}}>{sym[c.cell]}</button>:<span className={'c '+c.cell} title={tip[c.cell]}>{sym[c.cell]}</span>}</td>})}
     <td className="pct" style={{color:p==null?'#64748b':p>=95?'#86efac':p>=80?'#fcd34d':'#fca5a5'}}>{p==null?'—':p+'%'}</td></tr>})}
   </tbody></table>
   {!loading&&!shown.length&&<div className="muted" style={{padding:'10px 0'}}>{only?'No outstanding checks this week.':'No assigned vehicles found for this week.'}</div>}
   <div className="muted" style={{marginTop:10,display:'flex',gap:16,flexWrap:'wrap'}}><span>✓ Completed</span><span>✕ Outstanding</span><span>– Not on the road (no assignment or DVIC)</span><span>? No data synced that day</span><span>Future days are blank</span></div>
  </div>
  {sel&&selCell&&<div className="panel2">
   <div className="bar"><strong>{selRow?.label}</strong><span className="muted">{new Date(sel.date+'T12:00Z').toLocaleDateString('en-GB',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'})}</span><button style={{marginLeft:'auto'}} onClick={()=>setSel(null)}>Close</button></div>
   {selCell.cell==='done'?<div style={{marginTop:8,fontSize:13,display:'grid',gap:4}}>
    <div>Completed{selCell.info?.time?' at '+selCell.info.time:''} · Vehicle {selCell.regs.join(', ')}{selCell.info?.driver?' · Driver '+selCell.info.driver:''}</div>
    <div>New damage: {selCell.info?.newDamage?'Yes':'No'} · Existing damage: {selCell.info?.existing?'Yes':'No'} · Checklist alert: {selCell.info?.checklist?'Yes':'No'}</div></div>
   :<div style={{marginTop:8,fontSize:13,display:'grid',gap:8}}>
    <div>No completed ClearQuote check recorded · Vehicle {selCell.regs.join(', ')} · Driver {selCell.info?.driver||'not recorded'}</div>
    <div><button onClick={()=>void copyReminder()}>Copy reminder message</button> <span className="muted">{copied}</span></div></div>}
  </div>}
 </section>
}
