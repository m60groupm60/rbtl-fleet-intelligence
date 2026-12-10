// ==UserScript==
// @name RBTL Finish Evidence Sync
// @version 1.0
// @match https://logistics.amazon.co.uk/operations/*
// @grant GM_xmlhttpRequest
// @grant GM_getValue
// @grant GM_setValue
// @grant GM_registerMenuCommand
// @connect rbtl-fleet-intelligence-beta.vercel.app
// @connect www.rbtl-hub.co.uk
// ==/UserScript==
(()=>{'use strict';let busy=false;const area='cf4cfe64-b347-4e55-9b10-f1caf4159640';const day=d=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/London'}).format(d);
GM_registerMenuCommand('Configure finish sync',()=>{const token=prompt('Existing working hours sync token');if(token)GM_setValue('token',token);});
async function sync(from,to){const token=GM_getValue('token','');if(!token||busy)return;busy=true;try{for(let t=Date.parse(from);t<=Date.parse(to);t+=86400000){const date=new Date(t).toISOString().slice(0,10);const q=new URLSearchParams({historicalDay:'false',localDate:date,serviceAreaId:area,statsFromSummaries:'true'});const res=await fetch('/operations/execution/api/route-summaries?'+q,{credentials:'same-origin'});if(!res.ok)throw Error('Amazon '+res.status);const j=await res.json();if(!Array.isArray(j.rmsRouteSummaries))throw Error('Unexpected route response');const map=new Map();for(const route of j.rmsRouteSummaries){for(const d of route.transporters||[]){if(!d.transporterId)continue;const r=map.get(d.transporterId)||{driver_id:d.transporterId,work_date:date,last_event:0,route_codes:[],complete:true};const raw=d.lastDriverEventTime;const stamp=typeof raw==='number'?(raw<1e12?raw*1000:raw):Date.parse(raw);r.complete=r.complete&&d.itineraryStatus==='COMPLETED'&&d.driverSessionEnded===true&&Number.isFinite(stamp);if(Number.isFinite(stamp))r.last_event=Math.max(r.last_event,stamp);if(route.routeCode)r.route_codes.push(route.routeCode);map.set(d.transporterId,r);}}const rows=[...map.values()].filter(r=>r.complete&&r.last_event&&day(new Date(r.last_event))===date).map(({complete,...r})=>r);if(!rows.length)continue;await new Promise((resolve,reject)=>GM_xmlhttpRequest({method:'POST',url:'https://rbtl-fleet-intelligence-beta.vercel.app/api/working-hours/finish',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},data:JSON.stringify(rows),timeout:60000,onload:r=>r.status===200?resolve():reject(Error('HUB '+r.status)),onerror:reject,ontimeout:reject}));console.info('Finish evidence synced',date,rows.length);}}catch(e){console.error('Finish sync',e);}finally{busy=false;}}
function recent(){const now=new Date();void sync(day(new Date(now.getTime()-86400000)),day(now));}GM_registerMenuCommand('Sync recent 2 days',recent);GM_registerMenuCommand('Sync historical range (max 7 days)',()=>{const a=prompt('Start YYYY-MM-DD'),b=prompt('End YYYY-MM-DD');if(a&&b&&/^\d{4}-\d{2}-\d{2}$/.test(a)&&/^\d{4}-\d{2}-\d{2}$/.test(b)&&Date.parse(b)>=Date.parse(a)&&Date.parse(b)-Date.parse(a)<=6*86400000)void sync(a,b);});recent();setInterval(recent,900000);})();
