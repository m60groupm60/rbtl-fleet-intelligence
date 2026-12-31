'use client';
import {useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {shiftDate,londonToday} from './Rota';
import {capCss,dayLabel,Pm,sums,sundayOf,useCapacity,WeekBar} from './capacity-shared';

const FIELD_NAMES:Record<string,string>={route_target:'Route target',ecp:'ECP',notes:'Day note',spare_driver_target:'Spare driver target',week_notes:'Week notes'};
const when=(t:string)=>new Date(t).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Europe/London'});

export default function CapacityPlanning({db}:{db:SupabaseClient}){
 const [start,setStart]=useState(()=>sundayOf(londonToday()));
 const {data,error,loading,reload}=useCapacity(db,start);
 const [busy,setBusy]=useState(false),[msg,setMsg]=useState('');
 const fail=(e:any)=>setMsg(String(e?.message||e));

 async function logChange(date:string,field:string,oldV:any,newV:any){
  await db.from('capacity_history').insert({plan_date:date,field,old_value:oldV==null?null:String(oldV),new_value:newV==null?null:String(newV)});
 }
 async function saveDay(date:string,field:'route_target'|'ecp'|'notes',raw:string,oldV:number|string|null){
  const value=field==='notes'?raw.trim():(raw.trim()===''?null:Math.max(0,Math.round(Number(raw))));
  if(typeof value==='number'&&Number.isNaN(value)){setMsg('Please type a number.');return}
  if((value??'')===(oldV??''))return;
  setBusy(true);setMsg('');
  try{
   const {error:e}=await db.from('capacity_plan').upsert({plan_date:date,[field]:value,updated_at:new Date().toISOString()},{onConflict:'plan_date'});
   if(e)throw e;await logChange(date,field,oldV,value);await reload(true);
  }catch(e){fail(e)}finally{setBusy(false)}
 }
 async function saveWeek(field:'spare_driver_target'|'notes',raw:string,oldV:number|string|null){
  const value=field==='notes'?raw.trim():(raw.trim()===''?null:Math.max(0,Math.round(Number(raw))));
  if(typeof value==='number'&&Number.isNaN(value)){setMsg('Please type a number.');return}
  if((value??'')===(oldV??''))return;
  setBusy(true);setMsg('');
  try{
   const {error:e}=await db.from('capacity_week').upsert({week_start:start,[field]:value,updated_at:new Date().toISOString()},{onConflict:'week_start'});
   if(e)throw e;await logChange(start,field==='notes'?'week_notes':field,oldV,value);await reload(true);
  }catch(e){fail(e)}finally{setBusy(false)}
 }
 async function fillEcp(){
  if(!data)return;
  const todo=data.days.filter(d=>d.target!=null&&d.ecp==null);
  if(!todo.length){setMsg('Every day with a target already has an ECP.');return}
  if(!confirm(`Set ECP to the route target + 5% (rounded) for ${todo.length} day(s) that have a target but no ECP?`))return;
  setBusy(true);setMsg('');
  try{
   for(const d of todo){const v=Math.round((d.target as number)*1.05);
    const {error:e}=await db.from('capacity_plan').upsert({plan_date:d.date,ecp:v,updated_at:new Date().toISOString()},{onConflict:'plan_date'});if(e)throw e;await logChange(d.date,'ecp',null,v)}
   await reload(true);
  }catch(e){fail(e)}finally{setBusy(false)}
 }
 async function copyLastWeek(){
  if(!data)return;
  setBusy(true);setMsg('');
  try{
   const prev=shiftDate(start,-7);
   const {data:rows,error:e}=await db.from('capacity_plan').select('plan_date,route_target').gte('plan_date',prev).lte('plan_date',shiftDate(prev,6));
   if(e)throw e;
   const byDay:Record<string,number|null>={};for(const r of rows||[])byDay[r.plan_date]=r.route_target;
   const todo=data.days.filter(d=>d.target==null&&byDay[shiftDate(d.date,-7)]!=null);
   if(!todo.length){setMsg('Nothing to copy: last week has no targets, or this week already has them.');return}
   if(!confirm(`Copy last week's route targets into ${todo.length} empty day(s) this week?`)){return}
   for(const d of todo){const v=byDay[shiftDate(d.date,-7)] as number;
    const {error:e2}=await db.from('capacity_plan').upsert({plan_date:d.date,route_target:v,updated_at:new Date().toISOString()},{onConflict:'plan_date'});if(e2)throw e2;await logChange(d.date,'route_target',null,v)}
   await reload(true);
  }catch(e){fail(e)}finally{setBusy(false)}
 }

 const s=data?sums(data.days):null;
 return <section className="cap"><style>{capCss}</style>
  <WeekBar start={start} setStart={setStart} loading={loading||busy} right={<span style={{fontSize:12,color:error||msg?'#fca5a5':'#94a3b8'}}>{error||msg||(busy||loading?'Loading / saving…':'Auto-saves when you leave a box')}</span>}/>
  {error&&<div className="panel2 err">{error}</div>}
  {data&&s&&<>
   <div className="panel2">
    <div className="cap-bar" style={{marginBottom:10}}><h3 style={{margin:0}}>Plan the week</h3><span style={{marginLeft:'auto',display:'flex',gap:8,flexWrap:'wrap'}}><button disabled={busy} onClick={()=>void copyLastWeek()} title="Fill empty route targets from the same days last week">Copy last week’s targets</button><button disabled={busy} onClick={()=>void fillEcp()} title="Fill empty ECP boxes with the target plus 5%">Set ECP = target +5%</button></span></div>
    <table><thead><tr><th>Date</th><th>Route target</th><th>ECP</th><th>Rota</th><th>Drivers +/-</th><th>Vans</th><th>Vans +/-</th><th style={{textAlign:'left'}}>Planning note</th></tr></thead><tbody>
     {data.days.map(d=><tr key={d.date}><td>{dayLabel(d.date)}</td>
      <td><input type="number" min="0" aria-label={'Route target '+d.date} key={d.date+'t'+d.target} defaultValue={d.target??''} disabled={busy} onBlur={e=>void saveDay(d.date,'route_target',e.target.value,d.target)}/></td>
      <td><input type="number" min="0" aria-label={'ECP '+d.date} key={d.date+'e'+d.ecp} defaultValue={d.ecp??''} disabled={busy} onBlur={e=>void saveDay(d.date,'ecp',e.target.value,d.ecp)}/></td>
      <td>{d.rota}</td><td><Pm n={d.ecp==null?null:d.rota-d.ecp}/></td><td>{d.vans}</td><td><Pm n={d.ecp==null?null:d.vans-d.ecp}/></td>
      <td><input className="note" aria-label={'Note '+d.date} key={d.date+'n'+d.notes} defaultValue={d.notes} disabled={busy} placeholder="Add note…" onBlur={e=>void saveDay(d.date,'notes',e.target.value,d.notes)}/></td></tr>)}
    </tbody><tfoot><tr><td style={{color:'#94a3b8'}}>Week</td><td>{s.target}</td><td>{s.ecp}</td><td colSpan={5}></td></tr></tfoot></table>
    <div className="muted" style={{marginTop:8}}>Drivers come from the Rota (IN), vans from Fleet (not VOR). Drivers +/- = rota minus ECP. Vans +/- = vans minus ECP.</div>
   </div>
   <div className="panel2">
    <h3>Spare drivers and week notes</h3>
    <div className="cap-bar" style={{alignItems:'flex-start'}}>
     <label style={{display:'grid',gap:4,fontSize:12,color:'#94a3b8'}}>Spare driver target (this week)<input type="number" min="0" style={{width:120}} key={'sp'+data.spare} defaultValue={data.spare??''} disabled={busy} onBlur={e=>void saveWeek('spare_driver_target',e.target.value,data.spare)}/></label>
     <div style={{fontSize:13}}>Spare on the lowest day: <strong>{s.spareMin==null?'—':s.spareMin}</strong>{data.spare!=null&&s.spareMin!=null&&<> · <span style={{color:s.spareMin>=data.spare?'#86efac':'#fca5a5'}}>{s.spareMin>=data.spare?'target met':(data.spare-s.spareMin)+' short of target'}</span></>}</div>
     <label style={{display:'grid',gap:4,fontSize:12,color:'#94a3b8',flex:1,minWidth:260}}>Week notes<textarea rows={3} key={'wn'+data.weekNotes} defaultValue={data.weekNotes} disabled={busy} placeholder="Anything to remember about this week…" onBlur={e=>void saveWeek('notes',e.target.value,data.weekNotes)}/></label>
    </div>
   </div>
   <div className="panel2">
    <h3>Amendment history <span className="muted">(this week’s changes)</span></h3>
    {!data.history.length?<div className="muted">No changes recorded for this week yet.</div>:<table><thead><tr><th>When</th><th>Day</th><th>What</th><th style={{textAlign:'left'}}>Change</th></tr></thead><tbody>{data.history.map(h=><tr key={h.id}><td>{when(h.changed_at)}</td><td>{dayLabel(h.plan_date)}</td><td>{FIELD_NAMES[h.field]||h.field}</td><td style={{textAlign:'left'}}>{(h.old_value??'—')+'  →  '+(h.new_value||'—')}</td></tr>)}</tbody></table>}
   </div>
  </>}
 </section>
}
