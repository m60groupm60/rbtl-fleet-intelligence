'use client';
import {useCallback,useEffect,useState} from 'react';
import type {SupabaseClient} from '@supabase/supabase-js';
import {londonToday,shiftDate} from './Rota';

type Row={task_id:string;collection_date:string;route_code:string|null;driver_name:string|null;kind:string;state:string;reason:string|null;place:string|null;done_at:string|null;updated_at:string};
export type Status='collected'|'failed'|'outstanding'|'cancelled';
export function statusOf(state:string):Status{
 if(state==='PICKED_UP')return 'collected';
 if(state==='PICKUP_FAILED')return 'failed';
 if(state==='NOT_DELIVERED'||state==='TR_CANCELLED')return 'cancelled';
 return 'outstanding'; // PENDING_PICKUP, NOT_READY, YOU_ARE_NEXT, anything not yet attempted
}
const REASONS:Record<string,string>={BUSINESS_CLOSED:'Business closed',OBJECT_MISSING:'Item missing',SHIPMENT_NOT_READY:'Shipment not ready',COLLECTED_BY_CUSTOMER:'Collected by customer',INACCESSIBLE_PICKUP_LOCATION:'Inaccessible location',PICKUP_DECLINED:'Pick-up declined',LOCKER_ISSUE:'Locker issue',ADDRESS_NOT_FOUND:'Address not found',TR_CANCELLED:'Cancelled'};
const nice=(r:string|null)=>!r?'':REASONS[r]||r.toLowerCase().replace(/_/g,' ').replace(/^./,c=>c.toUpperCase());
const time=(t:string|null)=>t?new Date(t).toLocaleTimeString('en-GB',{hour:'2-digit',minute:'2-digit',timeZone:'Europe/London'}):'—';
const LABEL:Record<Status,string>={collected:'Collected',failed:'Failed',outstanding:'Outstanding',cancelled:'Cancelled'};

export default function Collections({db}:{db:SupabaseClient}){
 const [date,setDate]=useState(londonToday),[rows,setRows]=useState<Row[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(true),[filter,setFilter]=useState<'all'|Status>('all'),[q,setQ]=useState('');
 const load=useCallback(async()=>{
  setLoading(true);setError('');
  const {data,error:e}=await db.from('amazon_collections').select('*').eq('collection_date',date).order('route_code').range(0,4999);
  if(e)setError(/amazon_collections/.test(e.message)&&/(exist|schema cache|relation)/i.test(e.message)?'The collections table is not set up yet. Run SQL file 22_amazon_collections in Supabase, then refresh.':e.message);
  else setRows((data||[]) as Row[]);
  setLoading(false);
 },[db,date]);
 useEffect(()=>{void load();const t=window.setInterval(()=>void load(),5*60*1000);return()=>window.clearInterval(t)},[load]);
 const count=(s:Status)=>rows.filter(r=>statusOf(r.state)===s).length;
 const live=rows.filter(r=>statusOf(r.state)!=='cancelled');
 const order:Record<Status,number>={failed:0,outstanding:1,collected:2,cancelled:3};
 const shown=rows.filter(r=>(filter==='all'||statusOf(r.state)===filter)&&(!q||[r.place,r.driver_name,r.route_code,r.kind,nice(r.reason)].join(' ').toLowerCase().includes(q.toLowerCase()))).sort((a,b)=>order[statusOf(a.state)]-order[statusOf(b.state)]||(a.route_code||'').localeCompare(b.route_code||''));
 const reasons=Object.entries(rows.filter(r=>statusOf(r.state)==='failed').reduce<Record<string,number>>((m,r)=>{const k=nice(r.reason)||'No reason given';m[k]=(m[k]||0)+1;return m},{})).sort((a,b)=>b[1]-a[1]);
 const last=rows.map(r=>r.updated_at).sort().pop();
 return <section className="col"><style>{`
 .col{display:grid;gap:14px;color:#e2e8f0}
 .col button,.col input{background:#1c2b40;border:1px solid #ffffff22;color:#e2e8f0;border-radius:8px;padding:7px 12px;font-size:13px;font-family:inherit;cursor:pointer}
 .col .bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap}
 .col .cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px}
 .col .card{border:1px solid #ffffff18;border-radius:12px;padding:12px 16px;background:#111c2c;cursor:pointer;text-align:left}.col .card small{color:#94a3b8;font-size:11px;letter-spacing:.04em}.col .card b{display:block;font-size:30px;margin-top:4px}
 .col .card.collected{border-color:#1f6b45}.col .card.collected b{color:#86efac}.col .card.failed{border-color:#7f2d3b}.col .card.failed b{color:#fca5a5}.col .card.outstanding{border-color:#7a6a1e}.col .card.outstanding b{color:#fcd34d}
 .col .card.on{outline:2px solid #93c5fd}
 .col .panel2{background:#111c2c;border:1px solid #ffffff14;border-radius:14px;padding:16px;overflow:auto}
 .col table{width:100%;border-collapse:collapse;font-size:13px}.col th{color:#94a3b8;font-weight:500;font-size:11px;text-align:left;padding:6px 8px}.col td{padding:8px;border-top:1px solid #ffffff0d}
 .col tr.collected td{background:#10291f}.col tr.failed td{background:#331820}.col tr.outstanding td{background:#2f2810}.col tr.cancelled td{opacity:.55}
 .col .pill{padding:3px 10px;border-radius:999px;font-size:11px;font-weight:700}
 .col .pill.collected{background:#1c3a2e;color:#86efac}.col .pill.failed{background:#632b38;color:#ffb0b7}.col .pill.outstanding{background:#4d4020;color:#f6d77a}.col .pill.cancelled{background:#2a3446;color:#94a3b8}
 .col .muted{color:#94a3b8;font-size:12px}.col .err{color:#fca5a5}
 `}</style>
  <div className="bar"><button onClick={()=>setDate(shiftDate(date,-1))}>‹</button><input type="date" value={date} onChange={e=>e.target.value&&setDate(e.target.value)}/><button onClick={()=>setDate(shiftDate(date,1))}>›</button><button onClick={()=>setDate(londonToday())}>Today</button><button onClick={()=>void load()}>Refresh</button><input placeholder="Search place, driver, route…" value={q} onChange={e=>setQ(e.target.value)} style={{minWidth:230,cursor:'text'}}/><span className="muted" style={{marginLeft:'auto'}}>{loading?'Loading…':last?'Updated '+new Date(last).toLocaleString('en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Europe/London'}):'No data for this day'}</span></div>
  {error&&<div className="panel2 err">{error}</div>}
  <div className="cards">
   <button className={'card'+(filter==='all'?' on':'')} onClick={()=>setFilter('all')}><small>TOTAL COLLECTIONS</small><b>{live.length}</b></button>
   {(['collected','failed','outstanding'] as Status[]).map(s=><button key={s} className={'card '+s+(filter===s?' on':'')} onClick={()=>setFilter(filter===s?'all':s)}><small>{LABEL[s].toUpperCase()}</small><b>{count(s)}</b></button>)}
  </div>
  {reasons.length>0&&<div className="muted">Failed: {reasons.map(([k,n])=>k+' '+n).join(' · ')}</div>}
  <div className="panel2">
   <table><thead><tr><th>Status</th><th>Place</th><th>Type</th><th>Route</th><th>Driver</th><th>Time</th><th>Reason</th></tr></thead><tbody>
    {shown.map(r=>{const s=statusOf(r.state);return <tr key={r.task_id} className={s}><td><span className={'pill '+s}>{LABEL[s]}</span></td><td>{r.place||(r.kind==='doorstep'?'Customer doorstep':'—')}</td><td style={{textTransform:'capitalize'}}>{r.kind}</td><td>{r.route_code||'—'}</td><td>{r.driver_name||'—'}</td><td>{time(r.done_at)}</td><td>{nice(r.reason)||'—'}</td></tr>})}
   </tbody></table>
   {!loading&&!shown.length&&<div className="muted" style={{padding:'10px 0'}}>{rows.length?'Nothing matches this filter.':'No collections recorded for this day yet.'}</div>}
   <div className="muted" style={{marginTop:10}}>Green = collected · Red = failed (reason shown, e.g. business closed) · Yellow = still outstanding, no attempt yet · Grey = cancelled by Amazon. Refreshes every 5 minutes; the server pulls from Amazon every 30 minutes.</div>
  </div>
 </section>
}
