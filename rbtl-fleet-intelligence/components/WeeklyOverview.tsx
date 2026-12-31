'use client';
import {useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {londonToday} from './Rota';
import {capCss,dayLabel,Pm,sums,sundayOf,useCapacity,WeekBar} from './capacity-shared';

export default function WeeklyOverview({db,onEdit}:{db:SupabaseClient;onEdit:()=>void}){
 const [start,setStart]=useState(()=>sundayOf(londonToday()));
 const {data,error,loading}=useCapacity(db,start);
 const s=data?sums(data.days):null;
 const vor=data?.unavailable.filter(u=>u.status==='VOR')||[],ni=data?.unavailable.filter(u=>u.status!=='VOR')||[];
 return <section className="cap"><style>{capCss}</style>
  <WeekBar start={start} setStart={setStart} loading={loading} right={<button onClick={onEdit}>Edit in Capacity Planning</button>}/>
  {error&&<div className="panel2 err">{error}</div>}
  {loading&&!data&&<div className="muted">Loading…</div>}
  {data&&s&&<>
   <div className="cards">
    <div className="card"><small>Route target</small><b>{s.target||'—'}</b><span>Weekly target</span></div>
    <div className="card blue"><small>Actual ECP</small><b>{s.ecp||'—'}</b><span>Committed routes</span></div>
    <div className={'card '+(s.driverShort?'red':'green')}><small>Driver capacity</small><b>{s.driverShort?s.driverShort+' short':'Covered'}</b><span>{s.driverShort?'Additional shifts needed':'Rota covers ECP every day'}</span></div>
    <div className={'card '+(s.vanShort?'red':'green')}><small>Vehicle capacity</small><b>{s.vanShort?s.vanShort+' short':'Covered'}</b><span>{s.vanShort?'Peak shortage':'Vans cover ECP every day'}</span></div>
   </div>
   <div className="panel2">
    <h3>Weekly capacity</h3>
    <table><thead><tr><th></th><th colSpan={3}>ROUTES</th><th colSpan={2}><span className="grp" style={{display:'block',padding:'3px'}}>DRIVERS</span></th><th colSpan={2}><span className="grp" style={{display:'block',padding:'3px'}}>VEHICLES</span></th></tr>
     <tr><th>Date</th><th>Target</th><th>ECP</th><th>Rota</th><th>+/-</th><th>Vans</th><th>+/-</th></tr></thead><tbody>
     {data.days.map(d=><tr key={d.date} title={d.notes||undefined}><td>{dayLabel(d.date)}{d.notes&&<span title={d.notes} style={{marginLeft:6,color:'#94a3b8'}}>•</span>}</td><td>{d.target??'—'}</td><td>{d.ecp??'—'}</td><td>{d.rota}</td><td><Pm n={d.ecp==null?null:d.rota-d.ecp}/></td><td>{d.vans}</td><td><Pm n={d.ecp==null?null:d.vans-d.ecp}/></td></tr>)}
    </tbody></table>
    {data.days.some(d=>d.notes)&&<div className="muted" style={{marginTop:8}}>{data.days.filter(d=>d.notes).map(d=>dayLabel(d.date)+': '+d.notes).join(' · ')}</div>}
   </div>
   <div className="panel2">
    <h3>Spare drivers</h3>
    <div style={{fontSize:14}}>Target: <strong>{data.spare??'not set'}</strong> · Spare on the lowest day: <strong>{s.spareMin==null?'—':s.spareMin}</strong>{data.spare!=null&&s.spareMin!=null&&<> · <span style={{color:s.spareMin>=data.spare?'#86efac':'#fca5a5'}}>{s.spareMin>=data.spare?'target met':(data.spare-s.spareMin)+' short of target'}</span></>}</div>
    {data.weekNotes&&<div className="muted" style={{marginTop:8}}>Notes: {data.weekNotes}</div>}
   </div>
   <div className="panel2">
    <div className="cap-bar"><h3 style={{margin:0}}>Fleet availability</h3><span style={{marginLeft:'auto',color:s.vanShort?'#fca5a5':'#86efac',fontSize:12}}>{s.vanShort?s.vanShort+' vans short at peak':'Enough vans for the week'}</span></div>
    <div className="tiles" style={{margin:'12px 0'}}><div className="tile"><small>Fleet</small><b>{data.fleetTotal}</b></div><div className="tile g"><small>Available (not VOR)</small><b>{data.available}</b></div><div className="tile r"><small>VOR</small><b>{data.vor}</b></div><div className="tile y"><small>Not insured</small><b>{data.uninsured}</b></div></div>
    <div className="muted" style={{marginBottom:8}}>Fleet status as at {dayLabel(data.refDate)}. Vans in the table above count every active van that is not VOR.</div>
    {!data.unavailable.length?<div className="muted">All vehicles are available.</div>:<table><thead><tr><th>Registration</th><th>Status</th><th style={{textAlign:'left'}}>Reason</th></tr></thead><tbody>{[...vor,...ni].map(u=><tr key={u.registration}><td>{u.registration}</td><td><span className={'tag '+(u.status==='VOR'?'VOR':'NI')}>{u.status}</span></td><td style={{textAlign:'left'}}>{u.reason||'—'}</td></tr>)}</tbody></table>}
   </div>
  </>}
 </section>
}
